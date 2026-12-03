// A public form ID selects an owner-configured inbox. Never accept a recipient or arbitrary URL.
export function formspreeAction(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id)
    ? `https://formspree.io/f/${id}`
    : null;
}
