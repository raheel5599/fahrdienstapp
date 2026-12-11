import {loadFinance} from '../data/finance.js';
import {usePageData} from './usePageData.js';

const empty = {invoices:[],receipts:[],invoiceItems:[],unit:null};
export function useFinanceData(scope) {
  return usePageData(scope, loadFinance, empty);
}
