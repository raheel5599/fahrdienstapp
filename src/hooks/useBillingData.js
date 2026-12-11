import {loadBilling, loadInvoiceLinks} from '../data/billing.js';
import {usePageData} from './usePageData.js';

const empty = {cases:[],trips:[],customers:[],insurers:[],contracts:[],rates:[],unit:null};
export function useBillingData(scope) {
  return usePageData(scope, scope === 'rechnungen' ? loadInvoiceLinks : loadBilling, empty);
}
