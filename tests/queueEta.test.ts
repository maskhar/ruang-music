import test from 'node:test';
import assert from 'node:assert/strict';
import { queueWaitMinutes } from '../src/queueEta.js';

test('ETA request pertama memakai sisa lagu saat ini', () => {
  assert.equal(queueWaitMinutes([{ durationMs: 180_000 }], 0, 30_000), 1);
});

test('ETA menghitung durasi lagu antrean sebelumnya, bukan lagu sendiri', () => {
  const queue = [{ durationMs: 90_000 }, { durationMs: 150_000 }, { durationMs: 100_000 }];
  assert.equal(queueWaitMinutes(queue, 2, 30_000), 5);
});

test('ETA dibulatkan ke menit dan input invalid tidak menghasilkan angka negatif', () => {
  assert.equal(queueWaitMinutes([{ durationMs: 1 }], 1, -5), 1);
  assert.equal(queueWaitMinutes([{ durationMs: Number.NaN }], 2, Number.NaN), 0);
});
