import {readPages, readByIds} from './readPages.js';
import {userMessage} from '../lib/errors.js';
import { APP_CONFIG } from '../config/app.js';
import { supabase } from '../lib/supabase.js';

async function getUnitId(){
  const {data,error}=await supabase.from('business_units').select('id').eq('code',APP_CONFIG.businessUnitCode).eq('active',true).maybeSingle();
  if(error||!data) throw new Error('Geschaeftsbereich konnte nicht geladen werden.');
  return data.id;
}

export async function loadClients(scope) {
  const unitId = await getUnitId();
  const links = await readPages(() => supabase.from('customer_business_units')
    .select('customer_id', {count:'exact'}).eq('business_unit_id', unitId)
    .order('customer_id'), row => row.customer_id);
  const ids = links.map(row => row.customer_id);
  const fields = ['id','first_name','last_name','customer_type'];
  if (scope === 'directory') fields.push('customer_number','city','phone','email','is_regular','mobility','active');
  if (scope === 'dispatch') fields.push('street','postal_code','city','is_regular');
  const [rows, insurers] = await Promise.all([
    readByIds(ids, batch => supabase.from('customers').select(fields.join(','), {count:'exact'})
      .in('id',batch).order('id')),
    scope === 'directory' ? readByIds(ids, batch => supabase.from('customer_insurances')
      .select('id,customer_id,insurer_name,is_primary', {count:'exact'}).in('customer_id',batch)
      .order('is_primary',{ascending:false}).order('id')) : []
  ]);
  const primary = new Map();
  for (const insurer of insurers) {
    if (!primary.has(insurer.customer_id)) primary.set(insurer.customer_id, insurer.insurer_name);
  }
  return {clients: rows.map(row => ({
    ...mapClient(row), insurerName: primary.get(row.id), hasInsurance: primary.has(row.id)
  })).sort((a,b) => a.lastName.localeCompare(b.lastName,'de') || a.firstName.localeCompare(b.firstName,'de'))};
}

export async function loadClientRecord(id) {
  const unitId = await getUnitId();
  const {data, error} = await supabase.from('customers')
    .select('*,customer_business_units!inner(business_unit_id)')
    .eq('customer_business_units.business_unit_id',unitId).eq('id',id).single();
  if (error || !data) throw Error('Kundenakte konnte nicht geladen werden.');
  const related = table => supabase.from(table).select('*',{count:'exact'}).eq('customer_id',id);
  const [insurances, destinations, authorizations] = await Promise.all([
    readPages(() => related('customer_insurances').order('is_primary',{ascending:false}).order('id')),
    readPages(() => related('customer_destinations').eq('active',true).order('id')),
    readPages(() => related('customer_authorizations').order('id'))
  ]);
  return {client: {...mapClient(data), insurances, destinations, authorizations}};
}

export async function loadSavedDestinations(customerId) {
  const destinations = await readPages(() => supabase.from('customer_destinations')
    .select('id,label,address,directions,destination_type',{count:'exact'})
    .eq('customer_id',customerId).eq('active',true).order('sort_order').order('id'));
  return {destinations};
}

export async function loadDocumentAuthorizations(customerId) {
  const authorizations = await readPages(() => supabase.from('customer_authorizations')
    .select('id,authorization_type,treatment_type,approval_number,reference_number,prescription_date',{count:'exact'})
    .eq('customer_id',customerId).order('id'));
  return {authorizations};
}

function mapClient(c) {
  return {
    id:c.id,
    customerNumber:c.customer_number,
    privateBillingCycle:c.private_billing_cycle??'single',
    customerType:c.customer_type??'person',
    companyName:c.customer_type==='company'?c.last_name:'',
    firstName:c.first_name||'',
    lastName:c.last_name||'',
    fullName:[c.first_name,c.last_name].filter(Boolean).join(' '),
    birthDate:c.birth_date||'',
    phone:c.phone||'',
    email:c.email||'',
    street:c.street||'',
    postalCode:c.postal_code||'',
    city:c.city||'',
    addressExtra:c.address_extra||'',
    isRegular:c.is_regular,
    mobility:c.mobility,
    needsAssistance:c.needs_assistance,
    companionRequired:c.companion_required,
    notes:c.notes||'',
    active:c.active,
  };
}

async function invoke(body){
  const {data,error}=await supabase.functions.invoke('manage-customers',{body:{...body,businessUnitCode:APP_CONFIG.businessUnitCode}});
  if(error){
    let message=userMessage(error);
    try{message=(await error.context.json()).error||message;}catch{}
    return {ok:false,message:message||'Speichern fehlgeschlagen.'};
  }
  if(data?.error) return {ok:false,message:data.error};
  return {ok:true,data};
}

export const createClient=input=>invoke({action:'create_customer',...input});
export const updateClient=(customerId,input)=>invoke({action:'update_customer',customerId,...input});
export const savePayer=(customerId,input)=>invoke({action:'save_insurance',customerId,...input});
export const saveDestination=(customerId,input)=>invoke({action:'save_destination',customerId,...input});
export const saveApproval=(customerId,input)=>invoke({action:'save_authorization',customerId,...input});
