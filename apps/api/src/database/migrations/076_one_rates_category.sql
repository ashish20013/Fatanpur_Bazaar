-- C224 (owner 27 Dec) — farm rates and mandi rates are one category; its page shows both boards. Nothing is deleted: the
-- second category is only switched off (the admin can switch it on again), and both boards keep their own rates and history.
UPDATE categories SET name = 'Farm & mandi rates', name_hi = 'खेती-मंडी भाव' WHERE slug = 'bhav-kheti' AND feature_key = 'kheti_rates' AND name_hi = 'खेती के भाव';
UPDATE categories SET is_active = 0 WHERE slug = 'bhav-mandi' AND feature_key = 'mandi_rates';
