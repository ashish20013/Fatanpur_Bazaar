import type { Widen } from '../widen';

const hi = {
  village: 'गाँव / क्षेत्र',
  line1: 'घर / मोहल्ला',
  line1Hint: '',
  landmark: 'लैंडमार्क',
  landmarkHint: '',
  phone: 'मोबाइल',
  phoneHint: 'डिलीवरी के लिए',
  name: 'सामान किसे देना है',
  useGps: 'मेरी लोकेशन लें',
  fixPin: 'पिन ठीक करें',
  save: 'पता सहेजें',
  saved: 'पता सहेज लिया',
  outOfArea: 'यह पता हमारे 6 किमी क्षेत्र से बाहर है',
  default: 'मुख्य पता',
  edit: 'बदलें',
  delete: 'हटाएं',
};

const en: Widen<typeof hi> = {
  village: 'Village / area',
  line1: 'House / mohalla',
  line1Hint: '',
  landmark: 'Landmark',
  landmarkHint: '',
  phone: 'Mobile',
  phoneHint: 'For the delivery',
  name: 'Who should receive it',
  useGps: 'Use my location',
  fixPin: 'Adjust the pin',
  save: 'Save address',
  saved: 'Address saved',
  outOfArea: 'This address is outside our 6 km area',
  default: 'Default address',
  edit: 'Edit',
  delete: 'Delete',
};

export const address = { hi, en };
