-- v2 P14f (owner 26 Dec, point 7) - doctors by department, from the broad one to the small one; papers with their numbers before a
-- doctor is let in; a consultation called off before its time gives all the money back. Additive.
CREATE TABLE IF NOT EXISTS doctor_depts (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  parent_id  INT UNSIGNED NULL,
  slug       VARCHAR(60)  NOT NULL,
  name       VARCHAR(80)  NOT NULL,
  name_hi    VARCHAR(80)  NOT NULL,
  hint       VARCHAR(160) NULL,
  hint_hi    VARCHAR(160) NULL,
  is_active  TINYINT(1)   NOT NULL DEFAULT 1,
  sort_order INT          NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_doctor_dept_slug (slug),
  KEY idx_doctor_dept_parent (parent_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO doctor_depts (slug, parent_id, name, name_hi, hint, hint_hi, sort_order) VALUES
  ('general', NULL, 'General medicine', 'सामान्य रोग', 'Fever, cough, weakness, BP, sugar', 'बुखार, खाँसी, कमज़ोरी, बीपी, शुगर', 10),
  ('child', NULL, 'Child health', 'बच्चों के रोग', 'Child fever, loose motion, vaccines, weight', 'बच्चों का बुखार, दस्त, टीका, वज़न', 20),
  ('women', NULL, 'Women and pregnancy', 'महिला रोग और गर्भ', 'Periods, discharge, pregnancy, after birth', 'माहवारी, सफ़ेद पानी, गर्भ, प्रसव के बाद', 30),
  ('skin', NULL, 'Skin, hair and private problems', 'त्वचा, बाल और गुप्त रोग', 'Ringworm, itching, pimples, hair fall', 'दाद, खुजली, मुहाँसे, बाल झड़ना', 40),
  ('bone', NULL, 'Bones and joints', 'हड्डी, जोड़ और नस', 'Back pain, knee, arthritis, injury', 'कमर दर्द, घुटना, गठिया, चोट', 50),
  ('heart', NULL, 'Heart and blood pressure', 'दिल और बीपी', 'Chest pain, palpitations, high BP', 'सीने में दर्द, धड़कन, हाई बीपी', 60),
  ('brain', NULL, 'Brain and nerves', 'दिमाग और नस', 'Headache, fits, paralysis, tingling', 'सिरदर्द, मिर्गी, लकवा, झनझनाहट', 70),
  ('mind', NULL, 'Mind and sleep', 'मन और नींद', 'Anxiety, sadness, no sleep, leaving addiction', 'घबराहट, उदासी, नींद न आना, नशा छोड़ना', 80),
  ('stomach', NULL, 'Stomach, liver and piles', 'पेट, लीवर और बवासीर', 'Gas, acidity, jaundice, piles', 'गैस, एसिडिटी, पीलिया, बवासीर', 90),
  ('chest', NULL, 'Breathing and chest', 'साँस और छाती', 'Asthma, TB, long cough', 'दमा, टीबी, पुरानी खाँसी', 100),
  ('kidney', NULL, 'Kidney and urine', 'किडनी और पेशाब', 'Stones, burning urine, swelling', 'पथरी, पेशाब में जलन, सूजन', 110),
  ('hormone', NULL, 'Sugar, thyroid and hormones', 'शुगर, थायरॉइड और हार्मोन', 'Diabetes, thyroid, weight', 'शुगर, थायरॉइड, मोटापा', 120),
  ('eye', NULL, 'Eyes', 'आँख', 'Blurred sight, red eye, cataract', 'धुंधला दिखना, लाल आँख, मोतियाबिंद', 130),
  ('ent', NULL, 'Ear, nose, throat', 'कान, नाक, गला', 'Ear discharge, sinus, tonsils', 'कान बहना, साइनस, टॉन्सिल', 140),
  ('teeth', NULL, 'Teeth and gums', 'दाँत और मसूड़े', 'Toothache, cavity, bleeding gums', 'दाँत दर्द, कीड़ा, मसूड़ों से ख़ून', 150),
  ('surgery', NULL, 'Surgery', 'सर्जरी (ऑपरेशन)', 'Hernia, gall stones, lumps', 'हर्निया, पित्त की पथरी, गाँठ', 160),
  ('cancer', NULL, 'Cancer and blood', 'कैंसर और ख़ून के रोग', 'Lumps, low blood, cancer advice', 'गाँठ, ख़ून की कमी, कैंसर की सलाह', 170),
  ('pain', NULL, 'Pain and long illness', 'दर्द और लंबी बीमारी', 'Long pain, care at home', 'पुराना दर्द, घर पर देखभाल', 180),
  ('reports', NULL, 'Understanding reports', 'रिपोर्ट समझना', 'Blood test, X-ray, ultrasound report', 'ख़ून की जाँच, एक्स-रे, अल्ट्रासाउंड रिपोर्ट', 190),
  ('ayush', NULL, 'Ayurveda, homeopathy, Unani', 'आयुर्वेद, होम्योपैथी, यूनानी', 'Registered AYUSH doctors', 'पंजीकृत आयुष डॉक्टर', 200);

INSERT IGNORE INTO doctor_depts (slug, parent_id, name, name_hi, sort_order)
SELECT x.slug, p.id, x.name, x.name_hi, x.n FROM (
  SELECT 'general-physician' AS slug, 'general' AS parent, 'General physician' AS name, 'जनरल फ़िज़ीशियन (MBBS)' AS name_hi, 1 AS n
  UNION ALL SELECT 'internal-medicine' AS slug, 'general' AS parent, 'Internal medicine' AS name, 'मेडिसिन विशेषज्ञ (MD)' AS name_hi, 2 AS n
  UNION ALL SELECT 'family-medicine' AS slug, 'general' AS parent, 'Family medicine' AS name, 'फ़ैमिली डॉक्टर' AS name_hi, 3 AS n
  UNION ALL SELECT 'geriatrics' AS slug, 'general' AS parent, 'Geriatrics' AS name, 'बुज़ुर्गों के रोग' AS name_hi, 4 AS n
  UNION ALL SELECT 'infectious-disease' AS slug, 'general' AS parent, 'Infectious diseases' AS name, 'संक्रामक रोग' AS name_hi, 5 AS n
  UNION ALL SELECT 'paediatrics' AS slug, 'child' AS parent, 'Paediatrics' AS name, 'बाल रोग विशेषज्ञ' AS name_hi, 1 AS n
  UNION ALL SELECT 'neonatology' AS slug, 'child' AS parent, 'Neonatology' AS name, 'नवजात शिशु' AS name_hi, 2 AS n
  UNION ALL SELECT 'child-development' AS slug, 'child' AS parent, 'Child development' AS name, 'बच्चे का विकास और बोलना' AS name_hi, 3 AS n
  UNION ALL SELECT 'paediatric-surgery' AS slug, 'child' AS parent, 'Paediatric surgery' AS name, 'बच्चों की सर्जरी' AS name_hi, 4 AS n
  UNION ALL SELECT 'gynaecology' AS slug, 'women' AS parent, 'Gynaecology' AS name, 'स्त्री रोग विशेषज्ञ' AS name_hi, 1 AS n
  UNION ALL SELECT 'obstetrics' AS slug, 'women' AS parent, 'Obstetrics' AS name, 'गर्भावस्था और प्रसव' AS name_hi, 2 AS n
  UNION ALL SELECT 'high-risk-pregnancy' AS slug, 'women' AS parent, 'High-risk pregnancy' AS name, 'जोखिम वाली गर्भावस्था' AS name_hi, 3 AS n
  UNION ALL SELECT 'infertility' AS slug, 'women' AS parent, 'Infertility / IVF' AS name, 'निःसंतानता / IVF' AS name_hi, 4 AS n
  UNION ALL SELECT 'dermatology' AS slug, 'skin' AS parent, 'Dermatology' AS name, 'त्वचा रोग विशेषज्ञ' AS name_hi, 1 AS n
  UNION ALL SELECT 'trichology' AS slug, 'skin' AS parent, 'Hair loss' AS name, 'बाल झड़ना' AS name_hi, 2 AS n
  UNION ALL SELECT 'venereology' AS slug, 'skin' AS parent, 'Venereology' AS name, 'यौन रोग' AS name_hi, 3 AS n
  UNION ALL SELECT 'leprosy' AS slug, 'skin' AS parent, 'Vitiligo and leprosy' AS name, 'सफ़ेद दाग और कुष्ठ' AS name_hi, 4 AS n
  UNION ALL SELECT 'orthopaedics' AS slug, 'bone' AS parent, 'Orthopaedics' AS name, 'हड्डी रोग विशेषज्ञ' AS name_hi, 1 AS n
  UNION ALL SELECT 'spine' AS slug, 'bone' AS parent, 'Spine' AS name, 'रीढ़ और कमर' AS name_hi, 2 AS n
  UNION ALL SELECT 'joint-replacement' AS slug, 'bone' AS parent, 'Joint replacement' AS name, 'घुटना-कूल्हा बदलना' AS name_hi, 3 AS n
  UNION ALL SELECT 'rheumatology' AS slug, 'bone' AS parent, 'Rheumatology' AS name, 'गठिया-बाय' AS name_hi, 4 AS n
  UNION ALL SELECT 'sports-injury' AS slug, 'bone' AS parent, 'Sports injury' AS name, 'खेल की चोट' AS name_hi, 5 AS n
  UNION ALL SELECT 'rehabilitation' AS slug, 'bone' AS parent, 'Rehabilitation (PMR)' AS name, 'चोट के बाद की कसरत (PMR)' AS name_hi, 6 AS n
  UNION ALL SELECT 'cardiology' AS slug, 'heart' AS parent, 'Cardiology' AS name, 'दिल के डॉक्टर' AS name_hi, 1 AS n
  UNION ALL SELECT 'electrophysiology' AS slug, 'heart' AS parent, 'Heart rhythm' AS name, 'दिल की धड़कन' AS name_hi, 2 AS n
  UNION ALL SELECT 'cardiac-surgery' AS slug, 'heart' AS parent, 'Cardiac surgery' AS name, 'दिल की सर्जरी' AS name_hi, 3 AS n
  UNION ALL SELECT 'child-heart' AS slug, 'heart' AS parent, 'Paediatric cardiology' AS name, 'बच्चों का दिल' AS name_hi, 4 AS n
  UNION ALL SELECT 'neurology' AS slug, 'brain' AS parent, 'Neurology' AS name, 'नस और दिमाग के डॉक्टर' AS name_hi, 1 AS n
  UNION ALL SELECT 'epilepsy' AS slug, 'brain' AS parent, 'Epilepsy' AS name, 'मिर्गी' AS name_hi, 2 AS n
  UNION ALL SELECT 'stroke' AS slug, 'brain' AS parent, 'Stroke' AS name, 'लकवा' AS name_hi, 3 AS n
  UNION ALL SELECT 'neurosurgery' AS slug, 'brain' AS parent, 'Neurosurgery' AS name, 'दिमाग की सर्जरी' AS name_hi, 4 AS n
  UNION ALL SELECT 'psychiatry' AS slug, 'mind' AS parent, 'Psychiatry' AS name, 'मानसिक रोग विशेषज्ञ' AS name_hi, 1 AS n
  UNION ALL SELECT 'child-psychiatry' AS slug, 'mind' AS parent, 'Child psychiatry' AS name, 'बच्चों का मन और पढ़ाई' AS name_hi, 2 AS n
  UNION ALL SELECT 'de-addiction' AS slug, 'mind' AS parent, 'De-addiction' AS name, 'नशा मुक्ति' AS name_hi, 3 AS n
  UNION ALL SELECT 'sleep-medicine' AS slug, 'mind' AS parent, 'Sleep medicine' AS name, 'नींद की परेशानी' AS name_hi, 4 AS n
  UNION ALL SELECT 'gastroenterology' AS slug, 'stomach' AS parent, 'Gastroenterology' AS name, 'पेट रोग विशेषज्ञ' AS name_hi, 1 AS n
  UNION ALL SELECT 'hepatology' AS slug, 'stomach' AS parent, 'Hepatology' AS name, 'लीवर' AS name_hi, 2 AS n
  UNION ALL SELECT 'proctology' AS slug, 'stomach' AS parent, 'Piles and fistula' AS name, 'बवासीर, भगंदर' AS name_hi, 3 AS n
  UNION ALL SELECT 'gi-surgery' AS slug, 'stomach' AS parent, 'GI surgery' AS name, 'पेट की सर्जरी' AS name_hi, 4 AS n
  UNION ALL SELECT 'pulmonology' AS slug, 'chest' AS parent, 'Pulmonology' AS name, 'छाती रोग विशेषज्ञ' AS name_hi, 1 AS n
  UNION ALL SELECT 'tuberculosis' AS slug, 'chest' AS parent, 'Tuberculosis' AS name, 'टीबी' AS name_hi, 2 AS n
  UNION ALL SELECT 'asthma-allergy' AS slug, 'chest' AS parent, 'Asthma and allergy' AS name, 'दमा और एलर्जी' AS name_hi, 3 AS n
  UNION ALL SELECT 'nephrology' AS slug, 'kidney' AS parent, 'Nephrology' AS name, 'किडनी रोग' AS name_hi, 1 AS n
  UNION ALL SELECT 'urology' AS slug, 'kidney' AS parent, 'Urology' AS name, 'पेशाब और पथरी' AS name_hi, 2 AS n
  UNION ALL SELECT 'andrology' AS slug, 'kidney' AS parent, 'Andrology' AS name, 'पुरुष रोग' AS name_hi, 3 AS n
  UNION ALL SELECT 'diabetology' AS slug, 'hormone' AS parent, 'Diabetology' AS name, 'शुगर विशेषज्ञ' AS name_hi, 1 AS n
  UNION ALL SELECT 'endocrinology' AS slug, 'hormone' AS parent, 'Endocrinology' AS name, 'थायरॉइड और हार्मोन' AS name_hi, 2 AS n
  UNION ALL SELECT 'obesity' AS slug, 'hormone' AS parent, 'Weight management' AS name, 'वज़न और खान-पान' AS name_hi, 3 AS n
  UNION ALL SELECT 'ophthalmology' AS slug, 'eye' AS parent, 'Ophthalmology' AS name, 'आँख के डॉक्टर' AS name_hi, 1 AS n
  UNION ALL SELECT 'cataract' AS slug, 'eye' AS parent, 'Cataract' AS name, 'मोतियाबिंद' AS name_hi, 2 AS n
  UNION ALL SELECT 'retina' AS slug, 'eye' AS parent, 'Retina' AS name, 'आँख का पर्दा' AS name_hi, 3 AS n
  UNION ALL SELECT 'glaucoma' AS slug, 'eye' AS parent, 'Glaucoma' AS name, 'काला मोतिया' AS name_hi, 4 AS n
  UNION ALL SELECT 'squint' AS slug, 'eye' AS parent, 'Squint and child eyes' AS name, 'भेंगापन और बच्चों की आँख' AS name_hi, 5 AS n
  UNION ALL SELECT 'ent-specialist' AS slug, 'ent' AS parent, 'ENT specialist' AS name, 'कान-नाक-गला विशेषज्ञ' AS name_hi, 1 AS n
  UNION ALL SELECT 'hearing' AS slug, 'ent' AS parent, 'Hearing' AS name, 'कम सुनाई देना' AS name_hi, 2 AS n
  UNION ALL SELECT 'sinus' AS slug, 'ent' AS parent, 'Sinus and nose' AS name, 'साइनस और नाक' AS name_hi, 3 AS n
  UNION ALL SELECT 'head-neck' AS slug, 'ent' AS parent, 'Head and neck surgery' AS name, 'गला और गर्दन की सर्जरी' AS name_hi, 4 AS n
  UNION ALL SELECT 'dentistry' AS slug, 'teeth' AS parent, 'Dentistry' AS name, 'दाँत के डॉक्टर' AS name_hi, 1 AS n
  UNION ALL SELECT 'root-canal' AS slug, 'teeth' AS parent, 'Root canal' AS name, 'रूट कैनाल' AS name_hi, 2 AS n
  UNION ALL SELECT 'orthodontics' AS slug, 'teeth' AS parent, 'Braces' AS name, 'टेढ़े दाँत' AS name_hi, 3 AS n
  UNION ALL SELECT 'gums' AS slug, 'teeth' AS parent, 'Gum disease' AS name, 'मसूड़े' AS name_hi, 4 AS n
  UNION ALL SELECT 'oral-surgery' AS slug, 'teeth' AS parent, 'Oral surgery' AS name, 'जबड़ा और मुँह की सर्जरी' AS name_hi, 5 AS n
  UNION ALL SELECT 'general-surgery' AS slug, 'surgery' AS parent, 'General surgery' AS name, 'जनरल सर्जन' AS name_hi, 1 AS n
  UNION ALL SELECT 'laparoscopy' AS slug, 'surgery' AS parent, 'Laparoscopic surgery' AS name, 'दूरबीन से ऑपरेशन' AS name_hi, 2 AS n
  UNION ALL SELECT 'plastic-burns' AS slug, 'surgery' AS parent, 'Burns and plastic surgery' AS name, 'जलना और प्लास्टिक सर्जरी' AS name_hi, 3 AS n
  UNION ALL SELECT 'vascular' AS slug, 'surgery' AS parent, 'Vascular surgery' AS name, 'नसों की सर्जरी' AS name_hi, 4 AS n
  UNION ALL SELECT 'anaesthesia' AS slug, 'surgery' AS parent, 'Anaesthesia' AS name, 'बेहोशी के डॉक्टर' AS name_hi, 5 AS n
  UNION ALL SELECT 'medical-oncology' AS slug, 'cancer' AS parent, 'Medical oncology' AS name, 'कैंसर की दवा' AS name_hi, 1 AS n
  UNION ALL SELECT 'surgical-oncology' AS slug, 'cancer' AS parent, 'Surgical oncology' AS name, 'कैंसर की सर्जरी' AS name_hi, 2 AS n
  UNION ALL SELECT 'radiation-oncology' AS slug, 'cancer' AS parent, 'Radiation oncology' AS name, 'सिकाई (रेडिएशन)' AS name_hi, 3 AS n
  UNION ALL SELECT 'haematology' AS slug, 'cancer' AS parent, 'Haematology' AS name, 'ख़ून के रोग' AS name_hi, 4 AS n
  UNION ALL SELECT 'pain-medicine' AS slug, 'pain' AS parent, 'Pain medicine' AS name, 'दर्द विशेषज्ञ' AS name_hi, 1 AS n
  UNION ALL SELECT 'palliative' AS slug, 'pain' AS parent, 'Palliative care' AS name, 'गंभीर बीमारी में राहत' AS name_hi, 2 AS n
  UNION ALL SELECT 'pathology-opinion' AS slug, 'reports' AS parent, 'Pathology' AS name, 'ख़ून-पेशाब की रिपोर्ट' AS name_hi, 1 AS n
  UNION ALL SELECT 'radiology-opinion' AS slug, 'reports' AS parent, 'Radiology' AS name, 'एक्स-रे / सीटी की रिपोर्ट' AS name_hi, 2 AS n
  UNION ALL SELECT 'genetics' AS slug, 'reports' AS parent, 'Genetics' AS name, 'ख़ानदानी बीमारी' AS name_hi, 3 AS n
  UNION ALL SELECT 'ayurveda' AS slug, 'ayush' AS parent, 'Ayurveda (BAMS)' AS name, 'आयुर्वेद (BAMS)' AS name_hi, 1 AS n
  UNION ALL SELECT 'homeopathy' AS slug, 'ayush' AS parent, 'Homeopathy (BHMS)' AS name, 'होम्योपैथी (BHMS)' AS name_hi, 2 AS n
  UNION ALL SELECT 'unani' AS slug, 'ayush' AS parent, 'Unani (BUMS)' AS name, 'यूनानी (BUMS)' AS name_hi, 3 AS n
  UNION ALL SELECT 'naturopathy' AS slug, 'ayush' AS parent, 'Yoga and naturopathy (BNYS)' AS name, 'योग और प्राकृतिक चिकित्सा (BNYS)' AS name_hi, 4 AS n
) x JOIN doctor_depts p ON p.slug COLLATE utf8mb4_unicode_ci = x.parent COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS doctor_dept_map (
  doctor_id BIGINT UNSIGNED NOT NULL,
  dept_id   INT UNSIGNED    NOT NULL,
  PRIMARY KEY (doctor_id, dept_id),
  KEY idx_doctor_dept (dept_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE partner_applications ADD COLUMN IF NOT EXISTS doctor_dept_ids VARCHAR(80) NULL AFTER doctor_speciality;
ALTER TABLE kyc_documents MODIFY kind ENUM('SHOP_PHOTO','GST','FSSAI','BANK_PROOF','PAN','LICENCE','OTHER','AADHAAR','REGISTRATION','DEGREE') NOT NULL;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('doctor_docs_required', 'REGISTRATION,DEGREE,PAN,AADHAAR', 'string', 'order', 'Papers that must be accepted before a doctor is approved', 0);
-- owner 26 Dec: a service called off gives all the money back. The old wait of 2 hours goes, unless he set another himself.
UPDATE settings SET value = '0' WHERE `key` = 'consult_cancel_hours' AND value = '2';
-- the new picture (a doctor at his desk), only where the picture is still the one that shipped
UPDATE categories SET image_url = '/uploads/categories/seed/cat-video-doctor-600.webp', image_url_sm = '/uploads/categories/seed/cat-video-doctor-320.webp'
 WHERE feature_key = 'doctor' AND image_url = '/uploads/categories/seed/cat-doctors-600.webp';
