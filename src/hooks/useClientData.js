import {loadClients, loadClientRecord} from '../data/clients.js';
import {usePageData} from './usePageData.js';

const directory = {clients: []};
const record = {client: null};
export function useClientData(scope) {
  return usePageData(scope, loadClients, directory);
}
export function useClientRecord(id) {
  return usePageData(id, loadClientRecord, record);
}
