import { formspreeAction, submitEmail } from './formspree.js';

const $ = (id) => document.getElementById(id);
async function readConfig(path) {
  const res = await fetch(path, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) throw Error('Configuration unavailable');
  return res.json();
}

export function initContact(openDialog) {
  const desk = $('contact-dialog'),
    emailForm = $('email-form'),
    sendButton = $('email-send'),
    feedback = $('email-feedback'),
    confirmation = $('email-confirmation'),
    message = $('email-message'),
    form = $('handoff-form'),
    result = $('handoff-result'),
    brief = $('brief-input'),
    reply = $('reply-input');
  const pickers = [...desk.querySelectorAll('[data-channel]')];
  const offline = document.documentElement.hasAttribute('data-offline-preview');
  let channel = 'email',
    emailAction = null,
    channels = { email: null, voice: null },
    checking = false,
    statusKnown = true,
    requestId = 0;
  const drafts = { email: { text: '', reply: '' }, voice: { text: '', reply: '' } };
  function render() {
    const phone = channel === 'voice';
    const address = channels[channel];
    const directEmail = !checking && !phone && !!emailAction;
    pickers.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.channel === channel)));
    const badge = $('channel-state'),
      description = $('channel-description');
    badge.classList.toggle('connected', !checking && !!(directEmail || address));
    description.hidden = directEmail;
    if (checking) {
      badge.textContent = 'CHECKING CHANNEL';
      description.textContent = 'Checking contact options…';
    } else if (directEmail) {
      badge.textContent = 'EMAIL FORM';
      description.textContent = '';
    } else if (address) {
      badge.textContent = 'CHANNEL CONNECTED';
      description.textContent = phone
        ? 'Call the automated receptionist. It will ask for your name, a callback detail, and a brief for David.'
        : 'Email your brief to the intake inbox. It may be summarized by AI; your reply address and a message excerpt are forwarded privately to David on WhatsApp. Please leave out sensitive information.';
    } else {
      badge.textContent = 'PREVIEW MODE';
      description.textContent =
        (statusKnown
          ? `The ${phone ? 'phone line' : 'email inbox'} is not connected yet.`
          : 'Live channel status is unavailable.') +
        ' Try a sample below; nothing is sent or stored.';
    }
    const link = $('channel-link');
    link.hidden = checking || directEmail || !address;
    if (!link.hidden) {
      link.href = (phone ? 'tel:' : 'mailto:') + address;
      link.textContent = (phone ? 'Call ' : 'Email ') + address;
    } else link.removeAttribute('href');
    emailForm.hidden = !directEmail;
    $('sample-desk').hidden = checking || directEmail;
    $('preview-label').textContent =
      !phone && !address ? 'Preview email' : 'Preview WhatsApp handoff';
    $('brief-label').textContent = phone ? 'Sample call transcript' : 'Sample email';
    brief.placeholder = phone
      ? 'What would you tell the assistant on a call?'
      : 'Tell me about the project or role you have in mind…';
    $('reply-label').firstChild.textContent = phone ? 'Callback number ' : 'Reply address ';
    reply.type = phone ? 'tel' : 'email';
    reply.placeholder = phone ? 'International phone number' : 'you@example.com';
  }
  async function load() {
    if (offline) return render();
    const id = ++requestId;
    checking = true;
    render();
    try {
      if (channel === 'email') {
        // A static production asset: inbox delivery must not depend on a Function or WhatsApp.
        const config = await readConfig('/email-route.json').catch(() => null);
        if (id !== requestId) return;
        emailAction = formspreeAction(config?.formId);
        if (emailAction) return;
      }
      const config = await readConfig('/api/contact');
      if (id !== requestId) return;
      channels = {
        voice: /^\+[1-9]\d{7,14}$/.test(config.voice) ? config.voice : null,
        email: /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(config.email) ? config.email : null,
      };
      statusKnown = true;
    } catch {
      if (id !== requestId) return;
      channels = { voice: null, email: null };
      statusKnown = false;
    } finally {
      if (id === requestId) {
        checking = false;
        render();
      }
    }
  }
  document.querySelectorAll('[data-contact-open]').forEach((link) =>
    link.addEventListener('click', (event) => {
      if (!desk.showModal) return;
      event.preventDefault();
      confirmation.hidden = true;
      openDialog(desk);
      load();
    }),
  );
  pickers.forEach((button) =>
    button.addEventListener('click', () => {
      if (channel === button.dataset.channel) return;
      drafts[channel] = { text: brief.value, reply: reply.value };
      channel = button.dataset.channel;
      brief.value = drafts[channel].text;
      reply.value = drafts[channel].reply;
      brief.setCustomValidity('');
      form.hidden = false;
      result.hidden = true;
      load();
    }),
  );
  function setSending(busy) {
    sendButton.disabled = busy;
    message.readOnly = busy;
    $('email-reply').readOnly = busy;
    pickers.forEach((button) => {
      button.disabled = busy;
    });
  }
  function showFeedback(text) {
    feedback.textContent = text;
    feedback.hidden = !text;
  }
  emailForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sendButton.disabled || emailForm.hidden || !emailAction || !desk.open || offline) return;
    message.value = message.value.trim();
    if (message.value.length < 10) {
      message.setCustomValidity('Please enter at least 10 characters after trimming spaces.');
      message.reportValidity();
      return;
    }
    const id = requestId;
    setSending(true);
    showFeedback('Sending…');
    try {
      await submitEmail(emailAction, new FormData(emailForm));
      // A late response must not move a visitor who already dismissed or reopened the desk.
      if (id === requestId && desk.open) desk.close('email-submitted');
    } catch {
      if (id === requestId && desk.open) {
        showFeedback(
          'Your submission could not be confirmed. Your draft is still here. Please try again later.',
        );
      }
    } finally {
      if (id === requestId) setSending(false);
    }
  });
  message.addEventListener('input', () => message.setCustomValidity(''));
  $('sample-brief').addEventListener('click', () => {
    brief.setCustomValidity('');
    brief.value =
      channel === 'email'
        ? 'I’m looking for an engineer to build a camera-event dashboard. Could we discuss a CPU-first prototype and the operator interface?'
        : 'Hi David, I’m Alex. We’re hiring an AI engineer to connect our model pipeline to a customer dashboard. I’d like to arrange an introduction.';
    reply.value = channel === 'email' ? 'alex@example.com' : '';
    brief.focus();
  });
  brief.addEventListener('input', () => brief.setCustomValidity(''));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = brief.value.trim();
    if (text.length < 10) {
      brief.setCustomValidity('Please enter at least 10 non-space characters.');
      brief.reportValidity();
      return;
    }
    $('handoff-text').textContent =
      `Portfolio inquiry · ${channel === 'email' ? 'Email' : 'Phone'}\nReply to: ${reply.value.trim() || 'Not supplied'}\n\n${text}`;
    form.hidden = true;
    result.hidden = false;
    $('copy-status').textContent = '';
    $('handoff-text').focus();
  });
  $('edit-brief').addEventListener('click', () => {
    result.hidden = true;
    form.hidden = false;
    brief.focus();
  });
  $('copy-brief').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('handoff-text').textContent);
      $('copy-status').textContent = 'Copied to clipboard.';
    } catch {
      $('copy-status').textContent = 'Select the preview text and copy it manually.';
    }
  });
  desk.addEventListener('close', () => {
    requestId++;
    checking = false;
    emailAction = null;
    emailForm.reset();
    emailForm.hidden = true;
    setSending(false);
    showFeedback('');
    message.setCustomValidity('');
    form.reset();
    brief.setCustomValidity('');
    form.hidden = false;
    result.hidden = true;
    channel = 'email';
    drafts.email = { text: '', reply: '' };
    drafts.voice = { text: '', reply: '' };
    $('handoff-text').textContent = '';
    $('copy-status').textContent = '';
    if (desk.returnValue === 'email-submitted') {
      desk.returnValue = '';
      confirmation.hidden = false;
      history.replaceState(history.state, '', '#overview');
      $('overview').scrollIntoView();
      confirmation.focus({ preventScroll: true });
    }
  });
}
