import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

test('network-handoff health returns only a plain ok status', () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), 'app/api/auth/network-handoff/health/route.ts'),
    'utf8',
  );
  assert.match(source, /NextResponse\.json\(\{\s*ok\s*\}\)/);
  assert.equal(source.includes('supabaseHost'), false);
  assert.equal(source.includes('serviceRoleKeyLength'), false);
  assert.equal(source.includes('tableError'), false);
  assert.equal(source.includes('rpcError'), false);
  assert.equal(source.includes('arepfylnilkjmyduhwbz'), false);
  assert.equal(source.includes('getSupabaseServiceRoleKey'), false);
});
