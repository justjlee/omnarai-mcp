import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeInquiryBrief, normalizeInquiryInput, formatInquiryBrief, recordStanding, readStanding, standingNotice } from '../inquiry.js';
const id = 'OMN-R-ADIFF';
const claim_id = 'divergence-improves-reasoning';
const c = {claim_id, version:2, status:'refuted', evidence_level:'refuted', wording:'Old answers still help.', closed_reason:'A later test did not generalize.',status_history:[{to:'refuted',changed_at:'2026-11-24T01:00:00Z'}]};
const reg = (claims=[c]) => ({updated_at:'2026-12-06', claims});
const record = { id, title:'Earlier result', excerpt:'July result', contributors:['A'], evidence:'empirical', role:'anchor',relevanceScore:1};
const brief = r => composeInquiryBrief(normalizeInquiryInput({draft:'Old answers help.'}),{records:[r]},[]);
test('known sources keep the history and carry the correction in text and JSON',()=>{
  const r={...record,claim_standing:recordStanding(id,reg())}, b=brief(Object.freeze(r));
  assert.deepEqual(b.shared_ground,[]); assert.equal(b.sources[0].id,id);
  assert.equal(b.claim_checks[0].status,'refuted'); assert.ok(b.missing_evidence.length);
  assert.match(b.recommended_next_move.action,/divergence-improves-reasoning/);
  assert.match(standingNotice(r),/REFUTED/);assert.match(formatInquiryBrief(b),/A later test/);
});
test('old server, missing or conflicting links and bad states never promote a result',()=>{
  for(const row of [null,reg([]),reg([c,c]),reg([{...c,version:0}]),reg([{...c,status:'confirmed'}]),reg([{...c,closed_reason:null}]),reg([{...c,wording:{}}]),{...reg(),updated_at:'2026-02-30'}]){
    assert.equal(recordStanding(id,row).status,'unknown');
  }
  for(const field of [undefined,{...recordStanding(id,reg()),claim_id:'other'}]){
    const b=brief({...record,claim_standing:field});assert.equal(b.claim_checks[0].status,'unknown');assert.deepEqual(b.shared_ground,[]);
  }
  assert.equal(readStanding({id:'OMN-R-NEW'}).status,'unknown');
  assert.equal(readStanding({id:'constructor'}),null);
});
test('neither text nor similarity makes a mapping',()=>{
  const b=brief({...record,id:'OMN-001',excerpt:id,claim_standing:recordStanding(id,reg())});
  assert.equal(b.shared_ground.length,1);assert.equal(b.claim_checks,undefined);
});
test('registry changes propagate without hardcoding the verdict',()=>{
  const next={...c,version:3,status:'open',evidence_level:'untested',closed_reason:null,evidence_note:'Retest needed',status_history:[...c.status_history,{changed_at:'2026-12-04',to:'open'}]};
  const r=recordStanding(id,reg([next]));assert.equal(r.status,'open');assert.equal(r.reason,'Retest needed');
  assert.equal(readStanding({id,claim_standing:{...r,href:'https://bad.example'}}).href,'https://engine.omnarai.org/claims.json#'+claim_id);
});
