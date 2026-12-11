import {supabase} from '../lib/supabase.js';
import {APP_CONFIG} from '../config/app.js';
import {addDays} from '../lib/officeTasks.js';

const countOnly = {count:'exact', head:true};
async function count(query) {
  const result = await query;
  if (result.error || !Number.isInteger(result.count)) throw Error('Aufgaben konnten nicht gezählt werden.');
  return result.count;
}

export async function loadDashboardCounts(scope) {
  const {today, upcoming, billing, invoices, customers} = JSON.parse(scope);
  const {data:unit, error} = await supabase.from('business_units').select('id')
    .eq('code',APP_CONFIG.businessUnitCode).eq('active',true).single();
  if (error || !unit) throw Error('Geschäftsbereich fehlt.');
  const openCases = payer => supabase.from('trip_billing_cases').select('id',countOnly)
    .eq('business_unit_id',unit.id).eq('payer_type',payer).is('invoice_id',null)
    .not('billing_status','in','(completed,invoiced)');
  const openInvoices = payer => supabase.from('invoices').select('id',countOnly)
    .eq('business_unit_id',unit.id).eq('document_type','invoice').eq('status','open').eq('payer_type',payer);
  const authorizations = () => supabase.from('customer_authorizations')
    .select('id,customers!inner(customer_business_units!inner(business_unit_id))',countOnly)
    .eq('customers.customer_business_units.business_unit_id',unit.id).eq('customers.active',true);
  const expiredCounts = [];
  if (customers) {
    for (let offset=0; offset<upcoming.length; offset+=100) {
      expiredCounts.push(count(authorizations().lt('valid_until',today).in('customer_id',upcoming.slice(offset,offset+100))));
    }
  }
  const [insured, ready, privateOpen, insurerOverdue, ownOverdue, expiring, expired] = await Promise.all([
    billing ? count(openCases('insurer')) : 0,
    billing ? count(openCases('insurer').eq('billing_status','ready')) : 0,
    billing ? count(openCases('private').is('receipt_id',null)) : 0,
    billing ? count(openInvoices('insurer').lt('issue_date',addDays(today,-45))) : 0,
    invoices ? count(openInvoices('private').gt('gross_total',0).lt('due_date',today)
      .or('own_share_case_id.not.is.null,own_share_month.not.is.null')) : 0,
    customers ? count(authorizations().gte('valid_until',today).lte('valid_until',addDays(today,14))) : 0,
    Promise.all(expiredCounts)
  ]);
  return {counts:{insured, ready, privateOpen, insurerOverdue, ownOverdue, expiring,
    expired:expired.reduce((total,n)=>total+n,0)}};
}
