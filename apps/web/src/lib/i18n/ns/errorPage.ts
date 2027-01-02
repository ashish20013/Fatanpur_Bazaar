import type { Widen } from '../widen';

const hi = {
  title: 'कुछ गड़बड़ हो गई',
  body: 'माफ़ करें, कुछ तकनीकी दिक्कत आ गई। दोबारा कोशिश करें, या हमें Contact करें।',
  retry: 'दोबारा कोशिश करें',
};

const en: Widen<typeof hi> = {
  title: 'Something went wrong',
  body: 'Sorry, a technical problem occurred. Try again, or call us.',
  retry: 'Try again',
};

export const errorPage = { hi, en };
