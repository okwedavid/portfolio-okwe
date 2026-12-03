// A public form ID selects an owner-configured inbox. Never accept a recipient or arbitrary URL.
export function formspreeAction(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id)
    ? `https://formspree.io/f/${id}`
    : null;
}

// Request a receipt, not a hosted thank-you page. Never navigate to the returned `next` URL.
export async function submitEmail(endpoint, fields) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: new URLSearchParams(fields),
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('Submission not accepted');
  const receipt = await response.json();
  if (
    !receipt ||
    receipt.error ||
    receipt.errors?.length ||
    receipt.ok === false ||
    (receipt.ok !== true && typeof receipt.next !== 'string')
  ) {
    throw new Error('Submission not confirmed');
  }
}
