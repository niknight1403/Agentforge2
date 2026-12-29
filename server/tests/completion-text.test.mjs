import test from 'node:test';
import assert from 'node:assert/strict';
import { completionText } from '../completion-text.mjs';

const response = content => ({ choices: [{ message: { content } }] });
const text = value => ({ type: 'text', text: value });

test('nonempty assistant text and typed text fragments preserve whitespace across boundaries', () => {
  assert.equal(completionText(response('  useful plan  ')), 'useful plan');
  assert.equal(completionText({ error: null, choices: [{ finish_reason: 'stop', message: {
    role: 'assistant', refusal: null, tool_calls: null, content: [text('  build'), text(' and '), text('test  ')]
  } }] }), 'build and test');
});

test('missing, malformed, mixed, blank or coercible non-text content is rejected', () => {
  for (const payload of [null, 1, [], {}, {choices: {}}, {choices: []}, {choices: [null]},
    {choices: [{message: 'bad'}]}, {choices: {0: {message: {content:'bad'}}}}]) {
    assert.equal(completionText(payload), null);
  }
  for (const value of [undefined, null, false, 42, {}, {text:'bad'}, '  ', [], ['bad'],
    [text('  ')], [text({})], [text('a'), {type:'image_url'}], [text('a'), {type:'refusal'}],
    [{type:'text', text:'ok', error:{}}], [{text:'no type'}], [text('a'), null]]) {
    assert.equal(completionText(response(value)), null);
  }
});

test('provider errors, refusals, tool calls, partial output and non-assistant responses fail closed', () => {
  for (const rejection of [{error:{}}, {refusal:'denied'}, {tool_calls:[{}]}, {tool_call:{}},
    {function_call:{}}, {delta:{}}, {status:'incomplete'}, {partial:true}, {incomplete_details:{}}]) {
    for (const level of ['payload', 'choice', 'message']) {
      const payload = response('apparently valid plan');
      const target = level === 'payload' ? payload : level === 'choice' ? payload.choices[0] : payload.choices[0].message;
      Object.assign(target, rejection);
      assert.equal(completionText(payload), null);
    }
  }
  for (const finish_reason of [null, 'length', 'content_filter', 'tool_calls', 'function_call', 'error']) {
    assert.equal(completionText({choices:[{finish_reason, message:{content:'partial'}}]}), null);
  }
  for (const role of ['system', 'tool', 'user', null]) {
    assert.equal(completionText({choices:[{message:{role, content:'bad'}}]}), null);
  }
});
