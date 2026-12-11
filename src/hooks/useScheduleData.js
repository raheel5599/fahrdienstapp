import {loadSchedules} from '../data/schedules.js';
import {usePageData} from './usePageData.js';

const empty = {series:[],trips:[]};
export function useScheduleData(scope) {
  return usePageData(scope, loadSchedules, empty);
}
