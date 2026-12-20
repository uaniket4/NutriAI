-- Sprint 7 Phase 4: expand food catalogue with additional USDA FNDDS 2021-2023 survey foods.

-- All nutrient values are per 100 g from FoodData Central FNDDS (fdc.nal.usda.gov), CC0 1.0.

-- Serving gram weights come from FNDDS food_portion records for the same fdc_id.

-- data_status remains 'survey_reference': these are reference recipes, not universal Indian recipes.


insert into public.food_catalog_items (slug, category, preparation_state, dietary_classification)
values

  ('idli', 'grain', 'prepared', 'vegan'),
  ('upma', 'grain', 'prepared', 'vegan'),
  ('masala-dosa', 'grain', 'prepared', 'vegan'),
  ('vada', 'snack', 'fried', 'vegan'),
  ('white-rice-cooked', 'grain', 'cooked', 'vegan'),
  ('vegetable-biryani', 'prepared_dish', 'prepared', 'vegan'),
  ('chicken-biryani', 'prepared_dish', 'prepared', 'non_vegetarian'),
  ('sambar', 'legume', 'cooked', 'vegan'),
  ('vegetable-curry', 'prepared_dish', 'cooked', 'vegan'),
  ('channa-saag', 'prepared_dish', 'cooked', 'vegan'),
  ('milk-whole', 'dairy', 'raw', 'vegetarian'),
  ('yogurt-plain-whole', 'dairy', 'prepared', 'vegetarian'),
  ('paneer', 'dairy', 'prepared', 'vegetarian'),
  ('tofu', 'other', 'prepared', 'vegan'),
  ('egg-boiled', 'other', 'cooked', 'eggetarian'),
  ('egg-fried', 'other', 'fried', 'eggetarian'),
  ('chicken-breast-skinless', 'meat', 'baked', 'non_vegetarian'),
  ('fish-baked', 'meat', 'baked', 'non_vegetarian'),
  ('lentils-boiled', 'legume', 'cooked', 'vegan'),
  ('chickpeas-boiled', 'legume', 'cooked', 'vegan'),
  ('mung-beans-cooked', 'legume', 'cooked', 'vegan'),
  ('sprouts-cooked', 'vegetable', 'cooked', 'vegan'),
  ('peanuts', 'snack', 'prepared', 'vegan'),
  ('potato-boiled', 'vegetable', 'cooked', 'vegan'),
  ('spinach-cooked', 'vegetable', 'cooked', 'vegan'),
  ('okra-cooked', 'vegetable', 'cooked', 'vegan'),
  ('eggplant-cooked', 'vegetable', 'cooked', 'vegan')

on conflict (slug) do nothing;


insert into public.food_catalog_translations (food_id, language_code, name)
select item.id, translation.language_code, translation.name
from (
  values

    ('idli', 'en', 'Idli'),
    ('idli', 'hi', 'इडली'),
    ('idli', 'mr', 'इडली'),
    ('upma', 'en', 'Upma'),
    ('upma', 'hi', 'उपमा'),
    ('upma', 'mr', 'उपमा'),
    ('masala-dosa', 'en', 'Masala dosa'),
    ('masala-dosa', 'hi', 'मसाला डोसा'),
    ('masala-dosa', 'mr', 'मसाला डोसा'),
    ('vada', 'en', 'Vada / medu vada'),
    ('vada', 'hi', 'वड़ा / मेडू वड़ा'),
    ('vada', 'mr', 'वडा / मेडू वडा'),
    ('white-rice-cooked', 'en', 'White rice, cooked'),
    ('white-rice-cooked', 'hi', 'सफ़ेद चावल, पका हुआ'),
    ('white-rice-cooked', 'mr', 'तांदूळ, शिजवलेला'),
    ('vegetable-biryani', 'en', 'Vegetable biryani (FNDDS reference recipe)'),
    ('vegetable-biryani', 'hi', 'वेजिटेबल बिरयानी (FNDDS संदर्भ रेसिपी)'),
    ('vegetable-biryani', 'mr', 'भाज्यांची बिर्याणी (FNDDS संदर्भ पाककृती)'),
    ('chicken-biryani', 'en', 'Chicken biryani (FNDDS reference recipe)'),
    ('chicken-biryani', 'hi', 'चिकन बिरयानी (FNDDS संदर्भ रेसिपी)'),
    ('chicken-biryani', 'mr', 'चिकन बिर्याणी (FNDDS संदर्भ पाककृती)'),
    ('sambar', 'en', 'Sambar'),
    ('sambar', 'hi', 'सांभर'),
    ('sambar', 'mr', 'सांभार'),
    ('vegetable-curry', 'en', 'Vegetable curry (FNDDS reference recipe)'),
    ('vegetable-curry', 'hi', 'वेजिटेबल करी (FNDDS संदर्भ रेसिपी)'),
    ('vegetable-curry', 'mr', 'भाज्यांची करी (FNDDS संदर्भ पाककृती)'),
    ('channa-saag', 'en', 'Channa saag (FNDDS reference recipe)'),
    ('channa-saag', 'hi', 'छोले साग / चना साग (FNDDS संदर्भ रेसिपी)'),
    ('channa-saag', 'mr', 'छोले साग (FNDDS संदर्भ पाककृती)'),
    ('milk-whole', 'en', 'Whole milk'),
    ('milk-whole', 'hi', 'पूरा दूध'),
    ('milk-whole', 'mr', 'संपूर्ण दूध'),
    ('yogurt-plain-whole', 'en', 'Plain whole-milk yogurt'),
    ('yogurt-plain-whole', 'hi', 'सादा पूरा-दूध दही'),
    ('yogurt-plain-whole', 'mr', 'साधा संपूर्ण-दूध दही'),
    ('paneer', 'en', 'Paneer (FNDDS reference)'),
    ('paneer', 'hi', 'पनीर (FNDDS संदर्भ)'),
    ('paneer', 'mr', 'पनीर (FNDDS संदर्भ)'),
    ('tofu', 'en', 'Tofu (soybean curd)'),
    ('tofu', 'hi', 'टोफू / सोयाबीन कर्ड'),
    ('tofu', 'mr', 'टोफू / सोयाबीन दही'),
    ('egg-boiled', 'en', 'Boiled egg'),
    ('egg-boiled', 'hi', 'उबला अंडा'),
    ('egg-boiled', 'mr', 'उकडलेले अंडे'),
    ('egg-fried', 'en', 'Fried egg (with oil)'),
    ('egg-fried', 'hi', 'तेल में तला अंडा'),
    ('egg-fried', 'mr', 'तेलात शिजवलेले अंडे'),
    ('chicken-breast-skinless', 'en', 'Chicken breast, skinless, baked or broiled'),
    ('chicken-breast-skinless', 'hi', 'बिना-चमड़े का चिकन ब्रेस्ट, बेक/ग्रिल किया हुआ'),
    ('chicken-breast-skinless', 'mr', 'बिनबकललेला चिकन ब्रेस्ट, बेक/ग्रिल केलेला'),
    ('fish-baked', 'en', 'Fish, baked or broiled (generic)'),
    ('fish-baked', 'hi', 'मछली, बेक या ग्रिल की हुई'),
    ('fish-baked', 'mr', 'मासे, बेक किंवा ग्रिल केलेले'),
    ('lentils-boiled', 'en', 'Lentils, boiled (no added fat)'),
    ('lentils-boiled', 'hi', 'दाल, उबली हुई (बिना वसा)'),
    ('lentils-boiled', 'mr', 'डाळ, उकडलेली (विना चरबी)'),
    ('chickpeas-boiled', 'en', 'Chickpeas, boiled (no added fat)'),
    ('chickpeas-boiled', 'hi', 'काबुली चना, उबला हुआ (बिना वसा)'),
    ('chickpeas-boiled', 'mr', 'काबुली चणा, उकडलेला (चरबीनुसार)'),
    ('mung-beans-cooked', 'en', 'Mung beans, cooked'),
    ('mung-beans-cooked', 'hi', 'मूंग दाल, पकी हुई'),
    ('mung-beans-cooked', 'mr', 'मूग, शिजवलेली'),
    ('sprouts-cooked', 'en', 'Bean sprouts, cooked'),
    ('sprouts-cooked', 'hi', 'अंकुरित बीन्स, पकी हुई'),
    ('sprouts-cooked', 'mr', 'अंकुरित बीन्स, शिजवलेल्या'),
    ('peanuts', 'en', 'Peanuts (FNDDS, preparation NFS)'),
    ('peanuts', 'hi', 'मूँगफली (FNDDS, विधि अनिर्दिष्ट)'),
    ('peanuts', 'mr', 'शेंगदाणे (FNDDS, पद्धत NFS)'),
    ('potato-boiled', 'en', 'Potato, boiled (no added fat)'),
    ('potato-boiled', 'hi', 'आलू, उबला हुआ (बिना वसा)'),
    ('potato-boiled', 'mr', 'बटाटा, उकडलेला (चरबीनुसार)'),
    ('spinach-cooked', 'en', 'Spinach, cooked (no added fat)'),
    ('spinach-cooked', 'hi', 'पालक, पकी हुई (बिना वसा)'),
    ('spinach-cooked', 'mr', 'पालक, शिजवलेली (चरबीनुसार)'),
    ('okra-cooked', 'en', 'Okra / bhindi, cooked (no added fat)'),
    ('okra-cooked', 'hi', 'भिंडी, पकी हुई (बिना वसा)'),
    ('okra-cooked', 'mr', 'भिंडी, शिजवलेली (चरबीनुसार)'),
    ('eggplant-cooked', 'en', 'Eggplant / brinjal, cooked (no added fat)'),
    ('eggplant-cooked', 'hi', 'बैंगन, पका हुआ (बिना वसा)'),
    ('eggplant-cooked', 'mr', 'वांगा, शिजवलेला (चरबीनुसार)')

) as translation(slug, language_code, name)
join public.food_catalog_items as item on item.slug = translation.slug
on conflict (food_id, language_code) do nothing;


insert into public.food_catalog_aliases (food_id, language_code, alias)
select item.id, alias.language_code, alias.alias
from (
  values

    ('idli', 'en', 'idly'),
    ('upma', 'en', 'uppma'),
    ('upma', 'en', 'rava upma'),
    ('masala-dosa', 'en', 'masala dosai'),
    ('vada', 'en', 'medu vada'),
    ('vada', 'en', 'dahi vada'),
    ('white-rice-cooked', 'en', 'cooked rice'),
    ('white-rice-cooked', 'en', 'boiled rice'),
    ('white-rice-cooked', 'hi', 'चावल'),
    ('white-rice-cooked', 'mr', 'तांदूळ'),
    ('vegetable-biryani', 'en', 'veg biryani'),
    ('vegetable-biryani', 'hi', 'वेजिटेबल बिरयानी'),
    ('chicken-biryani', 'en', 'chicken briyani'),
    ('chicken-biryani', 'hi', 'चिकन बिरयानी'),
    ('sambar', 'en', 'sambhar'),
    ('sambar', 'hi', 'सांभर'),
    ('vegetable-curry', 'en', 'mixed vegetable curry'),
    ('vegetable-curry', 'hi', 'मिक्स वेजिटेबल करी'),
    ('channa-saag', 'en', 'chana saag'),
    ('channa-saag', 'hi', 'चना साग'),
    ('channa-saag', 'mr', 'छोले साग'),
    ('milk-whole', 'en', 'full cream milk'),
    ('milk-whole', 'hi', 'दूध'),
    ('milk-whole', 'mr', 'दूध'),
    ('yogurt-plain-whole', 'en', 'plain yogurt'),
    ('yogurt-plain-whole', 'en', 'curd'),
    ('yogurt-plain-whole', 'en', 'dahi'),
    ('yogurt-plain-whole', 'hi', 'दही'),
    ('yogurt-plain-whole', 'mr', 'दही'),
    ('paneer', 'en', 'cottage cheese (paneer)'),
    ('paneer', 'hi', 'पनीर'),
    ('paneer', 'mr', 'पनीर'),
    ('tofu', 'en', 'soybean curd'),
    ('tofu', 'hi', 'टोफू'),
    ('egg-boiled', 'en', 'boiled egg'),
    ('egg-boiled', 'en', 'poached egg'),
    ('egg-boiled', 'hi', 'उबला अंडा'),
    ('egg-boiled', 'mr', 'उकडलेले अंडे'),
    ('egg-fried', 'en', 'fried egg'),
    ('egg-fried', 'hi', 'तला अंडा'),
    ('egg-fried', 'mr', 'तळलेले अंडे'),
    ('chicken-breast-skinless', 'en', 'skinless chicken breast'),
    ('chicken-breast-skinless', 'en', 'chicken breast fillet'),
    ('chicken-breast-skinless', 'hi', 'चिकन ब्रेस्ट'),
    ('chicken-breast-skinless', 'mr', 'चिकन ब्रेस्ट'),
    ('fish-baked', 'en', 'baked fish'),
    ('fish-baked', 'en', 'grilled fish'),
    ('fish-baked', 'hi', 'बेक की हुई मछली'),
    ('fish-baked', 'mr', 'बेक केलेला मासा'),
    ('lentils-boiled', 'en', 'boiled lentils'),
    ('lentils-boiled', 'en', 'plain dal'),
    ('lentils-boiled', 'hi', 'उबली दाल'),
    ('lentils-boiled', 'mr', 'उकडलेली डाळ'),
    ('chickpeas-boiled', 'en', 'boiled chickpeas'),
    ('chickpeas-boiled', 'en', 'chana'),
    ('chickpeas-boiled', 'en', 'chole base'),
    ('chickpeas-boiled', 'hi', 'उबला चना'),
    ('chickpeas-boiled', 'mr', 'उकडलेला चणा'),
    ('mung-beans-cooked', 'en', 'moong dal'),
    ('mung-beans-cooked', 'en', 'mung dal'),
    ('mung-beans-cooked', 'hi', 'मूंग दाल'),
    ('mung-beans-cooked', 'mr', 'मूग'),
    ('sprouts-cooked', 'en', 'cooked sprouts'),
    ('sprouts-cooked', 'en', 'sprouts'),
    ('sprouts-cooked', 'hi', 'अंकुरित बीन्स'),
    ('sprouts-cooked', 'mr', 'अंकुरित बीन्स'),
    ('peanuts', 'en', 'groundnuts'),
    ('peanuts', 'en', 'mungfali'),
    ('peanuts', 'hi', 'मूँगफली'),
    ('peanuts', 'mr', 'शेंगदाणे'),
    ('potato-boiled', 'en', 'boiled potato'),
    ('potato-boiled', 'en', 'aloo'),
    ('potato-boiled', 'hi', 'उबला आलू'),
    ('potato-boiled', 'mr', 'उकडलेला बटाटा'),
    ('spinach-cooked', 'en', 'cooked spinach'),
    ('spinach-cooked', 'en', 'palak'),
    ('spinach-cooked', 'hi', 'पकी पालक'),
    ('spinach-cooked', 'mr', 'शिजवलेली पालक'),
    ('okra-cooked', 'en', 'bhindi'),
    ('okra-cooked', 'en', 'ladyfinger'),
    ('okra-cooked', 'en', 'okra'),
    ('okra-cooked', 'hi', 'भिंडी'),
    ('okra-cooked', 'mr', 'भिंडी'),
    ('eggplant-cooked', 'en', 'brinjal'),
    ('eggplant-cooked', 'en', 'baingan'),
    ('eggplant-cooked', 'en', 'aubergine'),
    ('eggplant-cooked', 'hi', 'बैंगन'),
    ('eggplant-cooked', 'mr', 'वांगा')

) as alias(slug, language_code, alias)
join public.food_catalog_items as item on item.slug = alias.slug
on conflict (food_id, language_code, normalized_alias) do nothing;


insert into public.food_catalog_nutrition (
  food_id, source_id, source_reference, data_status, source_context,
  energy_kcal_per_100g, protein_g_per_100g, carbohydrates_g_per_100g, fat_g_per_100g,
  fiber_g_per_100g, sugars_g_per_100g, sodium_mg_per_100g
)
select
  item.id,
  'usda-fdc-fndds-2021-2023-2024-10-31',
  nutrition.source_reference,
  'survey_reference',
  nutrition.source_context,
  nutrition.energy_kcal, nutrition.protein_g, nutrition.carbohydrates_g, nutrition.fat_g,
  nutrition.fiber_g, nutrition.sugars_g, nutrition.sodium_mg
from (
  values

    ('idli', '2708346', 'FNDDS reference recipe for steamed rice-and-lentil cakes; not a universal regional recipe.', 128, 6.36, 24.98, 0.35, 5.8, 1.85, 252),
    ('upma', '2709128', 'FNDDS reference recipe for seasoned semolina cooked in water or broth; variations exist across regions.', 87, 1.98, 13.81, 2.64, 1.3, 1.61, 98),
    ('masala-dosa', '2709129', 'FNDDS reference recipe for a filled dosa; filling composition varies widely.', 184, 5.46, 30.8, 4.27, 2.2, 1.1, 330),
    ('vada', '2709130', 'FNDDS reference recipe for a fried lentil-based savory donut; oil absorption varies by preparation.', 266, 12.75, 33.25, 9.73, 5.8, 1.31, 315),
    ('white-rice-cooked', '2708403', 'FNDDS survey food for cooked white rice; fat content not specified in source.', 129, 2.67, 27.99, 0.28, 0.4, 0.05, 244),
    ('vegetable-biryani', '2708985', 'FNDDS reference recipe for a vegetable rice dish; spice and oil content vary widely across households.', 109, 1.93, 17.91, 3.2, 1.2, 1.18, 177),
    ('chicken-biryani', '2706538', 'FNDDS reference recipe for a chicken and rice dish; spice and oil content vary widely across households.', 104, 7.15, 13.55, 2.38, 1.1, 1.88, 161),
    ('sambar', '2707430', 'FNDDS reference recipe for a lentil and vegetable stew; ingredient ratios vary across regions.', 86, 4.33, 11.77, 2.71, 4.0, 1.97, 207),
    ('vegetable-curry', '2710067', 'FNDDS reference recipe for a mixed-vegetable curry; oil and spice content vary widely.', 86, 1.6, 8.81, 5.27, 1.8, 3.18, 388),
    ('channa-saag', '2709632', 'FNDDS reference recipe combining chickpeas and leafy greens; spinach variety and oil content vary.', 89, 4.1, 8.79, 4.33, 3.0, 1.81, 270),
    ('milk-whole', '2705385', 'FNDDS survey food for whole cow milk; buffalo milk and regional varieties differ in composition.', 61, 3.27, 4.63, 3.2, 0, 4.81, 38),
    ('yogurt-plain-whole', '2705418', 'FNDDS survey food for plain yogurt made with whole milk.', 78, 3.82, 5.57, 4.48, 0, 4.09, 42),
    ('paneer', '2705740', 'FNDDS survey food for paneer; composition varies by milk source and preparation method.', 299, 15.86, 22.46, 15.52, 0, 23.33, 185),
    ('tofu', '2707435', 'FNDDS survey food for soybean curd; firm vs soft tofu differ in water content.', 61, 7.17, 1.18, 3.69, 0.2, 0.7, 8),
    ('egg-boiled', '2707154', 'FNDDS survey food for a whole egg boiled or poached; edible portion weight.', 143, 12.4, 0.96, 9.96, 0, 0.2, 129),
    ('egg-fried', '2707158', 'FNDDS survey food for a whole egg fried with added oil; oil type affects fat composition.', 192, 11.56, 0.9, 15.81, 0, 0.19, 228),
    ('chicken-breast-skinless', '2705956', 'FNDDS survey food for skinless chicken breast cooked from raw; edible portion weight.', 161, 30.22, 0, 3.52, 0, 0, 360),
    ('fish-baked', '2706225', 'FNDDS survey food for an unspecified fish type baked or broiled; species composition varies widely.', 208, 23, 0.01, 12.39, 0, 0.01, 307),
    ('lentils-boiled', '2707425', 'FNDDS survey food for lentils cooked from dried without added fat; plain boiled dal base.', 115, 8.97, 20.01, 0.38, 7.9, 1.79, 233),
    ('chickpeas-boiled', '2707416', 'FNDDS survey food for chickpeas cooked from dried without added fat; base for chole-style dishes.', 163, 8.81, 27.26, 2.58, 7.6, 4.77, 238),
    ('mung-beans-cooked', '2707389', 'FNDDS survey food for mung beans cooked from dried; also base for sprouts and khichdi-style dishes.', 156, 6.52, 17.8, 6.86, 7.1, 1.86, 218),
    ('sprouts-cooked', '2709871', 'FNDDS survey food for cooked bean sprouts; moong sprouts differ in composition and are not covered by this record.', 116, 9.8, 6.08, 6.93, 3.3, 2.83, 126),
    ('peanuts', '2707512', 'FNDDS survey food for peanuts where preparation is not specified; roasted and raw forms differ significantly.', 587, 24.35, 21.26, 49.66, 8.4, 4.9, 410),
    ('potato-boiled', '2709388', 'FNDDS survey food for potatoes boiled from fresh without added fat; aloo-sabzi-style dishes add spices and oil.', 93, 1.95, 21.46, 0.1, 1.5, 1.69, 159),
    ('spinach-cooked', '2709615', 'FNDDS survey food for fresh spinach cooked without added fat; palak-paneer-style dishes add dairy and oil.', 33, 3.41, 3.1, 0.7, 1.9, 0.49, 262),
    ('okra-cooked', '2709944', 'FNDDS survey food for fresh okra cooked without added fat; bhindi-sabzi-style dishes add spices and oil.', 35, 2.07, 7.99, 0.2, 3.4, 1.59, 132),
    ('eggplant-cooked', '2709929', 'FNDDS survey food for eggplant cooked without added fat; baingan-bharta-style dishes add spices, oil, and onion.', 27, 1.05, 6.3, 0.19, 3.2, 3.78, 127)

) as nutrition(slug, source_reference, source_context, energy_kcal, protein_g, carbohydrates_g, fat_g, fiber_g, sugars_g, sodium_mg)
join public.food_catalog_items as item on item.slug = nutrition.slug
on conflict (food_id, source_id, source_reference) do nothing;


insert into public.food_catalog_servings (
  food_id, source_id, source_reference, name_en, name_hi, name_mr, grams
)
select
  item.id,
  'usda-fdc-fndds-2021-2023-2024-10-31',
  serving.source_reference,
  serving.name_en, serving.name_hi, serving.name_mr, serving.grams
from (
  values

    ('idli', '2708346', '1 idli', '1 इडली', '1 इडली', 38.0),
    ('upma', '2709128', '1 cup, cooked', '1 कप, पका हुआ', '1 कप, शिजवलेला', 170.0),
    ('masala-dosa', '2709129', '1 small', '1 छोटा', '1 लहान', 113.0),
    ('masala-dosa', '2709129', '1 medium', '1 मध्यम', '1 मध्यम', 267.0),
    ('masala-dosa', '2709129', '1 large', '1 बड़ा', '1 मोठा', 523.0),
    ('vada', '2709130', '1 item, any size', '1 नग, कोई भी आकार', '1 नग, कोणताही आकार', 30.0),
    ('white-rice-cooked', '2708403', '1 cup, cooked', '1 कप, पका हुआ', '1 कप, शिजवलेला', 163.0),
    ('vegetable-biryani', '2708985', '1 cup', '1 कप', '1 कप', 172.0),
    ('chicken-biryani', '2706538', '1 cup', '1 कप', '1 कप', 196.0),
    ('sambar', '2707430', '1 cup', '1 कप', '1 कप', 248.0),
    ('vegetable-curry', '2710067', '1 cup', '1 कप', '1 कप', 240.0),
    ('channa-saag', '2709632', '1 cup', '1 कप', '1 कप', 245.0),
    ('milk-whole', '2705385', '1 cup', '1 कप', '1 कप', 244.0),
    ('milk-whole', '2705385', '1 fl oz', '1 fl oz', '1 fl oz', 30.5),
    ('yogurt-plain-whole', '2705418', '1 cup', '1 कप', '1 कप', 245.0),
    ('paneer', '2705740', '1 cup', '1 कप', '1 कप', 246.0),
    ('tofu', '2707435', '1 cup (1/2" cubes)', '1 कप (1/2" टुकड़े)', '1 कप (1/2" तुकडे)', 248.0),
    ('tofu', '2707435', '1 piece', '1 टुकड़ा', '1 तुकडा', 120.0),
    ('egg-boiled', '2707154', '1 egg', '1 अंडा', '1 अंडे', 50.0),
    ('egg-fried', '2707158', '1 egg', '1 अंडा', '1 अंडे', 55.0),
    ('chicken-breast-skinless', '2705956', '1 medium breast', '1 मध्यम ब्रेस्ट', '1 मध्यम ब्रेस्ट', 120.0),
    ('chicken-breast-skinless', '2705956', '1 cup, cooked, diced', '1 कप, पका हुआ, कटा हुआ', '1 कप, शिजवलेले, तुकडे केलेले', 135.0),
    ('fish-baked', '2706225', '1 cup', '1 कप', '1 कप', 135.0),
    ('fish-baked', '2706225', '1 small/regular fillet', '1 छोटा/सामान्य फिले', '1 लहान/सामान्य फिले', 90.0),
    ('lentils-boiled', '2707425', '1 cup', '1 कप', '1 कप', 180.0),
    ('chickpeas-boiled', '2707416', '1 cup', '1 कप', '1 कप', 180.0),
    ('mung-beans-cooked', '2707389', '1 cup', '1 कप', '1 कप', 185.0),
    ('sprouts-cooked', '2709871', '1 cup', '1 कप', '1 कप', 115.0),
    ('peanuts', '2707512', '1 oz', '1 oz', '1 oz', 28.35),
    ('peanuts', '2707512', '1 cup, without shell', '1 कप, बिना छिलके', '1 कप, बिनबकलकेले', 146.0),
    ('potato-boiled', '2709388', '1 medium', '1 मध्यम', '1 मध्यम', 170.0),
    ('potato-boiled', '2709388', '1 cup', '1 कप', '1 कप', 160.0),
    ('spinach-cooked', '2709615', '1 cup', '1 कप', '1 कप', 180.0),
    ('okra-cooked', '2709944', '1 cup', '1 कप', '1 कप', 160.0),
    ('eggplant-cooked', '2709929', '1 cup', '1 कप', '1 कप', 95.0)

) as serving(slug, source_reference, name_en, name_hi, name_mr, grams)
join public.food_catalog_items as item on item.slug = serving.slug
on conflict (food_id, source_id, source_reference, name_en) do nothing;


-- Backfill total sugars for the original eight records. The original seed left
-- sugars_g_per_100g NULL even though FNDDS nutrient 269 (Total Sugars) has values.
-- Only fills NULLs; no existing value is overwritten.
update public.food_catalog_nutrition as n
set sugars_g_per_100g = v.sugars
from (values
  ('chapati-roti-commercial-whole-wheat', 2.93),
  ('paratha-commercial-whole-wheat', 4.15),
  ('plain-dosa', 0.30),
  ('dal-butter-oil-reference', 1.71),
  ('lentil-curry-reference', 3.21),
  ('potato-pea-samosa', 1.28),
  ('palak-paneer-reference', 1.89),
  ('chicken-curry-reference', 2.56)
) as v(slug, sugars)
join public.food_catalog_items as item on item.slug = v.slug
where n.food_id = item.id
  and n.source_id = 'usda-fdc-fndds-2021-2023-2024-10-31'
  and n.sugars_g_per_100g is null;
