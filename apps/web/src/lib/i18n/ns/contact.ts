import type { Widen } from '../widen';

// contact: {
//   title: 'संपर्क फ़ॉर्म',
//   name: 'आपका नाम',
//   phone: 'मोबाइल नंबर',
//   subject: 'विषय',
//   subjectOptional: 'विषय (वैकल्पिक)',
//   message: 'आपका संदेश',
//   send: 'भेजें',
//   sending: 'भेजा जा रहा है…',
//   done: 'धन्यवाद — हम जल्द ही आपसे संपर्क करेंगे',
// },
const hi = {
  title: 'संपर्क फ़ॉर्म',
  name: 'आपका नाम',
  phone: 'मोबाइल नंबर',
  subject: 'विषय',
  subjectOptional: 'विषय (वैकल्पिक)',
  message: 'आपका संदेश',
  send: 'भेजें',
  sending: 'भेजा जा रहा है…',
  done: 'धन्यवाद — हम जल्द ही आपसे संपर्क करेंगे',
};

const en: Widen<typeof hi> = {
  title: 'Contact form',
  name: 'Your name',
  phone: 'Mobile number',
  subject: 'Subject',
  subjectOptional: 'Subject (optional)',
  message: 'Your message',
  send: 'Send',
  sending: 'Sending…',
  done: 'Thank you — we will get back to you soon',
};

export const contact = { hi, en };
