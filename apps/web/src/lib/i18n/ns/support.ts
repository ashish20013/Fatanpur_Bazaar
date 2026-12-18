/** v2 P6a — customer care chat words (customer, partner, rider; the staff hub is English). */
const hi = {
  title: 'मदद / चैट',
  care: 'कस्टमर केयर',
  you: 'आप',
  hours: (h: string) => `जवाब का समय: ${h}`,
  placeholder: 'अपनी बात लिखें…',
  send: 'भेजें',
  sending: 'भेज रहे हैं…',
  older: 'पुराने संदेश',
  empty: 'अभी कोई बातचीत नहीं — नीचे लिखकर भेजें',
  failed: 'संदेश नहीं गया — दोबारा भेजें',
  offline: 'इंटरनेट नहीं है — जुड़ते ही दोबारा भेजें',
  noNumbers: 'किसी का फ़ोन नंबर नहीं दिखता — सारी बात यहीं होती है',
};
const en: typeof hi = {
  title: 'Help / chat',
  care: 'Customer care',
  you: 'You',
  hours: (h) => `We answer: ${h}`,
  placeholder: 'Write your message…',
  send: 'Send',
  sending: 'Sending…',
  older: 'Older messages',
  empty: 'No conversation yet — write below',
  failed: 'Message not sent — send again',
  offline: 'No internet — send again once connected',
  noNumbers: "Nobody's phone number is shown — everything happens here",
};
export const support = { hi, en };
