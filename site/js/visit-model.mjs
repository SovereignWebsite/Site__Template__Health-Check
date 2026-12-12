import { validateAnswers } from './questionnaire.mjs';
import { formatValue } from './results.mjs';
import { subjectPrefix, liveOrigin } from './visit-config.mjs';
import { hasRecoveryPhrase } from './mail-store.mjs';

export function recipientEmail(value) {
  const email = String(value ?? '').trim();
  if (email.length > 254 || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) || email.includes('..')) {
    throw Error('Enter one test email address.');
  }
  return email;
}

// Explicit selection only. Internal IDs, keys, the patient label and other answers stay out.
export function reportText(questions, response, selected) {
  if (!response || !validateAnswers(questions, response.answers).ok) throw Error('No complete response.');
  const items = questions.filter(q => selected.has(q.id));
  if (!items.length || items.length !== selected.size) throw Error('Choose one or more answers.');
  return ['Health check | Synthetic test report', 'Fictional answers for testing only.',
    '', ...items.map(q => q.text + '  ' + formatValue(q, response.answers[q.id]))].join('\n');
}

export function messageFor(kind, target, share = null, original = null) {
  if (kind === 'invite') return {
    to: target, subject: subjectPrefix + 'Invitation',
    body: 'Please try this blank assessment with fictional answers only.\n\n' + liveOrigin + '/google/\n\nThis test link contains no personal information and gives no access to saved responses.',
  };
  if (kind === 'report') {
    if (!share || share.recipient !== target || !share.webViewLink) throw Error('No active report.');
    return { to: target, subject: subjectPrefix + 'Shared report',
      body: 'Please review the fictional report at this restricted Drive link and reply to confirm it opened.\n\n' + share.webViewLink + '\n\nTest data only. Please do not include personal information in your reply.' };
  }
  if (kind === 'reply') {
    if (!original?.messageId || !original.threadId) throw Error('Missing reply details.');
    return { to: original.from, subject: original.subject, body: 'Thank you. This is a reply to the fictional Health Check test.',
      threadId: original.threadId, inReplyTo: original.messageId };
  }
  return { to: target, subject: subjectPrefix + 'Test message', body: 'Hello, this is a Health Check test. Please reply without including any personal information.' };
}

export function validateDraft(draft) {
  recipientEmail(draft.to);
  if (!/^(?:re: )?\[Health Check test\] [^\r\n]+$/i.test(draft.subject)
    || draft.subject.length > 150 || /[^ -~]/.test(draft.subject)) throw Error('Use a short test subject.');
  if (!draft.body.trim() || new TextEncoder().encode(draft.body).length > 8000) throw Error('Keep the test message short.');
  if (hasRecoveryPhrase(draft.subject, draft.body)) {
    throw Error('Do not put a recovery phrase in an email.');
  }
}
