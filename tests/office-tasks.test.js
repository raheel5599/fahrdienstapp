import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOfficeTasks, addDays, berlinToday } from '../src/lib/officeTasks.js';
import { PERMISSIONS } from '../src/auth/permissions.js';
import { hasPermission } from '../src/auth/permissions.js';

// 11.12.2026, 10:00 Uhr in Berlin (Winterzeit, UTC+1)
const now = new Date('2026-12-11T09:00:00Z');
const today = '2026-12-11';
const tomorrow = '2026-12-12';
const all = () => true;
const build = input => buildOfficeTasks({ can: all, permissions: PERMISSIONS, now, ...input });
const byId = (tasks, id) => tasks.find(task => task.id === id);

test('Berlin date and day arithmetic', () => {
  assert.equal(berlinToday(now), today);
  assert.equal(berlinToday(new Date('2026-12-11T23:30:00Z')), '2026-12-12');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('no data produces no tasks', () => {
  assert.deepEqual(build({}), []);
});

test('unassigned trips today are urgent, tomorrow only a warning; cancelled and assigned trips are ignored', () => {
  const tasks = build({ trips: [
    { id: 1, date: today, time: '14:00', status: 'offen', driverId: null },
    { id: 2, date: tomorrow, time: '08:00', status: 'offen', driverId: null },
    { id: 3, date: today, time: '15:00', status: 'storniert', driverId: null },
    { id: 4, date: today, time: '15:00', status: 'geplant', driverId: 'd1', driver: 'Imran' },
    { id: 5, date: addDays(today, 2), time: '08:00', status: 'offen', driverId: null }
  ] });
  const task = byId(tasks, 'trips-unassigned');
  assert.equal(task.count, 2);
  assert.equal(task.tone, 'danger');
  assert.equal(task.detail, '1 heute · 1 morgen');
  assert.deepEqual(task.action.target, { page: 'disposition' });
  assert.equal(build({ trips: [{ id: 2, date: tomorrow, status: 'offen' }] })[0].tone, 'warn');
});

test('planned trips whose pickup time passed without departure are reported as late', () => {
  const tasks = build({ trips: [
    { id: 1, date: today, time: '09:30', status: 'geplant', driverId: 'd1' }, // 30 min vorbei
    { id: 2, date: today, time: '09:50', status: 'geplant', driverId: 'd1' }, // erst 10 min
    { id: 3, date: today, time: '09:00', status: 'auf_dem_weg', driverId: 'd1' }, // bereits unterwegs
    { id: 4, date: today, time: '', status: 'geplant', driverId: 'd1' }
  ] });
  assert.equal(byId(tasks, 'trips-late').count, 1);
});

test('billing tasks count open insurer and private cases and link to the right pipeline view', () => {
  const tasks = build({ billingCases: [
    { id: 'a', payer_type: 'insurer', billing_status: 'review' },
    { id: 'b', payer_type: 'insurer', billing_status: 'ready' },
    { id: 'c', payer_type: 'insurer', billing_status: 'ready', invoice_id: 'inv' },
    { id: 'd', payer_type: 'insurer', billing_status: 'completed' },
    { id: 'e', payer_type: 'private', billing_status: 'review' },
    { id: 'f', payer_type: 'private', billing_status: 'review', receipt_id: 'r1' }
  ] });
  const insurer = byId(tasks, 'billing-insurer');
  assert.equal(insurer.count, 2);
  assert.equal(insurer.detail, '1 zu prüfen · 1 freigegeben');
  assert.deepEqual(insurer.action.target, { page: 'abrechnung', view: 'cases' });
  const privateTask = byId(tasks, 'billing-private');
  assert.equal(privateTask.count, 1);
  assert.deepEqual(privateTask.action.target, { page: 'abrechnung', view: 'private' });
});

test('overdue own-share invoices and long-open insurer invoices', () => {
  const tasks = build({ invoices: [
    { id: 1, document_type: 'invoice', payer_type: 'private', own_share_case_id: 'x', status: 'open', gross_total: 10, due_date: '2026-12-01' },
    { id: 2, document_type: 'invoice', payer_type: 'private', own_share_case_id: 'x', status: 'open', gross_total: 10, due_date: '2026-12-20' },
    { id: 3, document_type: 'invoice', payer_type: 'private', own_share_case_id: 'x', status: 'paid', gross_total: 10, due_date: '2026-11-01' },
    { id: 4, document_type: 'invoice', payer_type: 'insurer', status: 'open', issue_date: '2026-10-01' },
    { id: 5, document_type: 'invoice', payer_type: 'insurer', status: 'open', issue_date: '2026-12-01' }
  ] });
  assert.equal(byId(tasks, 'invoices-own-share-overdue').count, 1);
  assert.deepEqual(byId(tasks, 'invoices-own-share-overdue').action.target, { page: 'rechnungen', view: 'reminders' });
  assert.equal(byId(tasks, 'invoices-insurer-overdue').count, 1);
});

test('authorizations: expiring soon, or expired only when trips are still planned', () => {
  const clients = [
    { id: 'c1', authorizations: [{ valid_until: '2026-12-20' }, { valid_until: '2027-03-01' }] },
    { id: 'c2', authorizations: [{ valid_until: '2026-11-30' }] },
    { id: 'c3', authorizations: [{ valid_until: '2026-11-30' }] },
    { id: 'c4', active: false, authorizations: [{ valid_until: '2026-12-15' }] }
  ];
  const trips = [{ id: 1, customerId: 'c2', date: tomorrow, status: 'geplant', driverId: 'd' }];
  const task = byId(build({ clients, trips }), 'customers-authorizations');
  assert.equal(task.count, 2);
  assert.equal(task.tone, 'danger');
  assert.match(task.detail, /1 abgelaufen trotz geplanter Fahrten/);
});

test('fleet deadlines use the mapped camelCase fields', () => {
  const tasks = build({
    vehicles: [{ id: 'v1', tuvDue: '2026-12-01', serviceDue: '2026-12-31' }, { id: 'v2', tuvDue: '2027-06-01' }, { id: 'v3', active: false, tuvDue: '2026-01-01' }],
    drivers: [{ id: 'd1', licenseExpiry: '2026-12-24' }, { id: 'd2', licenseExpiry: '2030-01-01' }]
  });
  const vehicles = byId(tasks, 'vehicles-due');
  assert.equal(vehicles.count, 2);
  assert.equal(vehicles.tone, 'danger');
  assert.equal(byId(tasks, 'drivers-license').count, 1);
});

test('unread messages appear only when known and positive', () => {
  assert.equal(byId(build({ unreadMessages: 3 }), 'messages-unread').count, 3);
  assert.equal(byId(build({ unreadMessages: 0 }), 'messages-unread'), undefined);
  assert.equal(byId(build({ unreadMessages: null }), 'messages-unread'), undefined);
});

test('tasks respect role permissions', () => {
  const input = {
    trips: [{ id: 1, date: today, status: 'offen' }],
    billingCases: [{ id: 'a', payer_type: 'insurer', billing_status: 'review' }],
    drivers: [{ id: 'd1', licenseExpiry: '2026-12-24' }],
    unreadMessages: 2
  };
  const driverTasks = buildOfficeTasks({ can: p => hasPermission('driver', p), permissions: PERMISSIONS, now, ...input });
  assert.equal(driverTasks.some(t => t.group === 'Abrechnung'), false);
  const officeTasks = buildOfficeTasks({ can: p => hasPermission('office', p), permissions: PERMISSIONS, now, ...input });
  assert.ok(officeTasks.some(t => t.id === 'trips-unassigned'));
});

test('urgent tasks come first', () => {
  const tasks = build({
    unreadMessages: 1,
    trips: [{ id: 1, date: today, status: 'offen' }],
    billingCases: [{ id: 'a', payer_type: 'insurer', billing_status: 'review' }]
  });
  assert.deepEqual(tasks.map(t => t.tone), ['danger', 'warn', 'info']);
});

test('dashboard counts preserve the tasks and links without transferring individual records', () => {
  const full = build({
    billingCases: [
      {payer_type:'insurer',billing_status:'ready'},
      {payer_type:'insurer',billing_status:'review'},
      {payer_type:'private',billing_status:'review'}
    ],
    invoices: [
      {payer_type:'insurer',document_type:'invoice',status:'open',issue_date:'2026-09-01'},
      {payer_type:'private',document_type:'invoice',status:'open',own_share_case_id:'a',gross_total:5,due_date:'2026-11-01'}
    ],
    clients: [{id:'a',authorizations:[{valid_until:tomorrow}]}]
  });
  const counts = {insured:2, ready:1, privateOpen:1, insurerOverdue:1, ownOverdue:1, expiring:1, expired:0};
  assert.deepEqual(build({counts}),full);
  assert.deepEqual(build({counts,can:()=>false}),[]);
});
