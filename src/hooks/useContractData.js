import {loadContracts} from '../data/contracts.js';
import {usePageData} from './usePageData.js';

const empty = {insurers:[],contracts:[],rates:[],unit:null};
export function useContractData(scope) {
  return usePageData(scope, loadContracts, empty);
}
