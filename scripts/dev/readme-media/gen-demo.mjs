// Generates a made-up "Acme Shop" repository (fake names only) used for the README screenshots.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.argv[2];
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(root, { recursive: true });
const w = (rel, text) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text.trimStart() + '\n'); };
const env = { ...process.env, GIT_AUTHOR_NAME: 'Demo Dev', GIT_AUTHOR_EMAIL: 'demo@example.com', GIT_COMMITTER_NAME: 'Demo Dev', GIT_COMMITTER_EMAIL: 'demo@example.com' };
const git = (...a) => execFileSync('git', a, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const day = n => { const d = new Date(Date.now() - n * 864e5); d.setHours(10, 0, 0, 0); return d.toISOString(); };
const commit = (msg, daysAgo, ai) => { git('add', '-A'); execFileSync('git', ['commit', '-q', '-m', msg + (ai ? '\n\nCo-Authored-By: Claude <noreply@anthropic.com>' : '')], { cwd: root, env: { ...env, GIT_AUTHOR_DATE: day(daysAgo), GIT_COMMITTER_DATE: day(daysAgo) } }); };

git('init', '-q'); git('checkout', '-q', '-b', 'main');
w('package.json', '{ "name": "acme-shop", "version": "1.0.0", "dependencies": { "express": "^4.19.0", "pg": "^8.11.0" } }');

// ---- data layer
w('db/schema.sql', `
CREATE TABLE CUSTOMERS (ID NUMBER PRIMARY KEY, EMAIL VARCHAR2(120), NAME VARCHAR2(80));
CREATE TABLE ORDERS (ID NUMBER PRIMARY KEY, CUSTOMER_ID NUMBER, STATE VARCHAR2(20), TOTAL NUMBER, PLACED_AT DATE);
CREATE TABLE ORDER_ITEMS (ID NUMBER PRIMARY KEY, ORDER_ID NUMBER, SKU VARCHAR2(30), QTY NUMBER, PRICE NUMBER);
CREATE TABLE PAYMENTS (ID NUMBER PRIMARY KEY, ORDER_ID NUMBER, AMOUNT NUMBER, PAID_AT DATE);
ALTER TABLE ORDERS ADD CONSTRAINT fk_orders_customer FOREIGN KEY (CUSTOMER_ID) REFERENCES CUSTOMERS (ID);
ALTER TABLE ORDER_ITEMS ADD CONSTRAINT fk_items_order FOREIGN KEY (ORDER_ID) REFERENCES ORDERS (ID);
ALTER TABLE PAYMENTS ADD CONSTRAINT fk_pay_order FOREIGN KEY (ORDER_ID) REFERENCES ORDERS (ID);
`);
w('src/data/db.ts', `export function query(sql: string, params: unknown[] = []) { return Promise.resolve({ sql, params, rows: [] as any[] }); }`);
w('src/data/customerRepo.ts', `
import { query } from './db';
export async function findCustomer(id: number) { return (await query('SELECT * FROM CUSTOMERS WHERE ID = $1', [id])).rows[0]; }
export async function saveCustomer(email: string, name: string) { return query('INSERT INTO CUSTOMERS (EMAIL, NAME) VALUES ($1, $2)', [email, name]); }
`);
w('src/data/orderRepo.ts', `
import { query } from './db';
import { OrderState } from '../services/orderState';
export async function loadOrder(id: number) { return (await query('SELECT * FROM ORDERS WHERE ID = $1', [id])).rows[0]; }
export async function listOrders(customerId: number) { return (await query('SELECT * FROM ORDERS WHERE CUSTOMER_ID = $1', [customerId])).rows; }
export async function saveState(id: number, state: OrderState) { return query('UPDATE ORDERS SET STATE = $1 WHERE ID = $2', [state, id]); }
export async function insertOrder(customerId: number, total: number) { return query('INSERT INTO ORDERS (CUSTOMER_ID, TOTAL) VALUES ($1, $2)', [customerId, total]); }
export async function insertItem(orderId: number, sku: string, qty: number, price: number) { return query('INSERT INTO ORDER_ITEMS (ORDER_ID, SKU, QTY, PRICE) VALUES ($1,$2,$3,$4)', [orderId, sku, qty, price]); }
`);
w('src/data/paymentRepo.ts', `
import { query } from './db';
export async function recordPayment(orderId: number, amount: number) { return query('INSERT INTO PAYMENTS (ORDER_ID, AMOUNT) VALUES ($1, $2)', [orderId, amount]); }
`);
commit('Add schema and data layer', 13, false);

// ---- services
w('src/services/orderState.ts', `
export enum OrderState { Placed, Paid, Shipped, Delivered, Cancelled }
`);
w('src/services/orderService.ts', `
import { OrderState } from './orderState';
import { loadOrder, saveState, insertOrder, insertItem } from '../data/orderRepo';
import { reserve, release } from './inventoryService';
import { notify } from './notificationService';

export async function placeOrder(customerId: number, items: { sku: string; qty: number; price: number }[]) {
  const total = items.reduce((t, i) => t + i.qty * i.price, 0);
  const order = await insertOrder(customerId, total);
  for (const i of items) { await reserve(i.sku, i.qty); await insertItem(1, i.sku, i.qty, i.price); }
  await saveState(1, OrderState.Placed);
  await notify(customerId, 'order placed');
  return order;
}

export async function markPaid(orderId: number) {
  const order = await loadOrder(orderId);
  if (order.state === OrderState.Placed) {
    order.state = OrderState.Paid;
    await saveState(orderId, OrderState.Paid);
  }
}

export async function ship(orderId: number) {
  const order = await loadOrder(orderId);
  if (order.state === OrderState.Paid) {
    order.state = OrderState.Shipped;
    await saveState(orderId, OrderState.Shipped);
    await notify(order.customerId, 'shipped');
  }
}

export async function deliver(orderId: number) {
  const order = await loadOrder(orderId);
  if (order.state === OrderState.Shipped) {
    order.state = OrderState.Delivered;
    await saveState(orderId, OrderState.Delivered);
  }
}

export async function cancel(orderId: number) {
  const order = await loadOrder(orderId);
  if (order.state === OrderState.Placed) {
    order.state = OrderState.Cancelled;
    await saveState(orderId, OrderState.Cancelled);
    await release(order.sku, order.qty);
  }
}
`);
w('src/services/inventoryService.ts', `
export async function reserve(sku: string, qty: number) { return { sku, qty, ok: true }; }
export async function release(sku: string, qty: number) { return { sku, qty, ok: true }; }
export async function stockLevel(sku: string) { return 10; }
`);
w('src/services/notificationService.ts', `
export async function notify(customerId: number, message: string) { return fetch('https://mail.example.com/send', { method: 'POST', body: JSON.stringify({ customerId, message }) }); }
`);
w('src/services/paymentService.ts', `
import { recordPayment } from '../data/paymentRepo';
import { markPaid } from './orderService';
import { notify } from './notificationService';
export async function charge(orderId: number, amount: number) {
  const res = await fetch('https://pay.example.com/charge', { method: 'POST', body: JSON.stringify({ orderId, amount }) });
  if (res.ok) { await recordPayment(orderId, amount); await markPaid(orderId); await notify(1, 'payment received'); }
  return res.ok;
}
`);
w('src/services/customerService.ts', `
import { findCustomer, saveCustomer } from '../data/customerRepo';
export async function register(email: string, name: string) { return saveCustomer(email, name); }
export async function profile(id: number) { return findCustomer(id); }
`);
commit('Add order, payment and inventory services', 11, true);

// ---- api
w('src/api/server.ts', `
import express from 'express';
import { orders } from './orders';
import { payments } from './payments';
import { customers } from './customers';
export const app = express();
orders(app); payments(app); customers(app);
`);
w('src/api/orders.ts', `
import { placeOrder, ship, deliver, cancel } from '../services/orderService';
import { listOrders } from '../data/orderRepo';
export function orders(app: any) {
  app.get('/orders', async (req: any, res: any) => res.json(await listOrders(Number(req.query.customer))));
  app.post('/orders', async (req: any, res: any) => res.json(await placeOrder(req.body.customerId, req.body.items)));
  app.post('/orders/:id/ship', async (req: any, res: any) => res.json(await ship(Number(req.params.id))));
  app.post('/orders/:id/deliver', async (req: any, res: any) => res.json(await deliver(Number(req.params.id))));
  app.post('/orders/:id/cancel', async (req: any, res: any) => res.json(await cancel(Number(req.params.id))));
}
`);
w('src/api/payments.ts', `
import { charge } from '../services/paymentService';
export function payments(app: any) {
  app.post('/payments', async (req: any, res: any) => res.json({ ok: await charge(req.body.orderId, req.body.amount) }));
}
`);
w('src/api/customers.ts', `
import { register, profile } from '../services/customerService';
export function customers(app: any) {
  app.post('/customers', async (req: any, res: any) => res.json(await register(req.body.email, req.body.name)));
  app.get('/customers/:id', async (req: any, res: any) => res.json(await profile(Number(req.params.id))));
}
`);
commit('Expose orders, payments and customers over HTTP', 8, true);

// ---- ui
w('src/ui/OrderPage.tsx', `
import { useEffect, useState } from 'react';
export function OrderPage({ customerId }: { customerId: number }) {
  const [orders, setOrders] = useState<any[]>([]);
  useEffect(() => { fetch('/orders?customer=' + customerId).then(r => r.json()).then(setOrders); }, [customerId]);
  const cancelOrder = (id: number) => fetch('/orders/' + id + '/cancel', { method: 'POST' });
  return <ul>{orders.map(o => <li key={o.id}>{o.id} <button onClick={() => cancelOrder(o.id)}>cancel</button></li>)}</ul>;
}
`);
w('src/ui/CartPage.tsx', `
import { useState } from 'react';
export function CartPage({ customerId }: { customerId: number }) {
  const [items] = useState<{ sku: string; qty: number; price: number }[]>([]);
  const checkout = () => fetch('/orders', { method: 'POST', body: JSON.stringify({ customerId, items }) });
  return <button onClick={checkout}>Checkout</button>;
}
`);
commit('Add order and cart pages', 5, false);

// ---- tests (cover some, leave others untested)
w('tests/orderService.test.ts', `
import { markPaid, ship } from '../src/services/orderService';
test('paid orders can ship', async () => { await markPaid(1); await ship(1); });
`);
w('tests/paymentService.test.ts', `
import { charge } from '../src/services/paymentService';
test('charge succeeds', async () => { await charge(1, 10); });
`);
w('tests/customerService.test.ts', `
import { register } from '../src/services/customerService';
test('register', async () => { await register('a@example.com', 'A'); });
`);
commit('Add tests for order, payment and customer services', 3, true);

// small follow-up changes so the Changes view has something to say
fs.appendFileSync(path.join(root, 'src/services/inventoryService.ts'), 'export async function restock(sku: string, qty: number) { return { sku, qty }; }\n');
commit('Add restock to inventory', 2, true);
fs.appendFileSync(path.join(root, 'src/ui/OrderPage.tsx'), '// TODO: pagination\n');
commit('Note pagination todo', 1, false);
console.log('demo repo ready:', root);
