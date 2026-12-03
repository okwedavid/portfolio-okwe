// Only publish the public form ID on a production Netlify build. No secrets or email addresses.
import { writeFile } from 'node:fs/promises';
import { formspreeAction } from '../src/formspree.js';

const id = process.env.CONTEXT === 'production' ? process.env.FORMSPREE_FORM_ID?.trim() : '';
if (id && !formspreeAction(id)) {
  throw new Error('FORMSPREE_FORM_ID must be the public ID after /f/, not a URL or email address.');
}
await writeFile('dist/email-route.json', JSON.stringify({ formId: id || null }) + '\n');
