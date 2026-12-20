insert into public.food_catalog_sources (
  source_id,
  name,
  edition,
  source_url,
  license,
  license_url,
  attribution,
  notes
) values (
  'usda-fdc-fndds-2021-2023-2024-10-31',
  'USDA FoodData Central, Food and Nutrient Database for Dietary Studies',
  'FNDDS 2021-2023, published 2024-10-31',
  'https://fdc.nal.usda.gov/download-datasets/',
  'CC0 1.0 Universal',
  'https://creativecommons.org/publicdomain/zero/1.0/',
  'USDA Agricultural Research Service, FoodData Central',
  'Survey/reference recipe records are source-attributed but are not laboratory-verified values or universal Indian recipes.'
)
on conflict (source_id) do nothing;

insert into public.food_catalog_items (slug, category, preparation_state, dietary_classification)
values
  ('chapati-roti-commercial-whole-wheat', 'grain', 'prepared', 'vegetarian'),
  ('paratha-commercial-whole-wheat', 'grain', 'prepared', 'vegetarian'),
  ('plain-dosa', 'grain', 'prepared', 'vegan'),
  ('dal-butter-oil-reference', 'legume', 'cooked', 'vegetarian'),
  ('lentil-curry-reference', 'legume', 'cooked', 'vegetarian'),
  ('potato-pea-samosa', 'snack', 'fried', 'vegetarian'),
  ('palak-paneer-reference', 'prepared_dish', 'cooked', 'vegetarian'),
  ('chicken-curry-reference', 'meat', 'cooked', 'non_vegetarian')
on conflict (slug) do nothing;

insert into public.food_catalog_translations (food_id, language_code, name)
select item.id, translation.language_code, translation.name
from (
  values
    ('chapati-roti-commercial-whole-wheat', 'en', 'Chapati or roti (commercial whole wheat)'),
    ('chapati-roti-commercial-whole-wheat', 'hi', 'व्यावसायिक साबुत गेहूँ की चपाती / रोटी'),
    ('chapati-roti-commercial-whole-wheat', 'mr', 'व्यावसायिक संपूर्ण गव्हाची पोळी / चपाती'),
    ('paratha-commercial-whole-wheat', 'en', 'Paratha (commercial whole wheat)'),
    ('paratha-commercial-whole-wheat', 'hi', 'पराठा (व्यावसायिक साबुत गेहूँ)'),
    ('paratha-commercial-whole-wheat', 'mr', 'पराठा (व्यावसायिक संपूर्ण गहू)'),
    ('plain-dosa', 'en', 'Plain dosa (reference recipe)'),
    ('plain-dosa', 'hi', 'सादा डोसा (संदर्भ रेसिपी)'),
    ('plain-dosa', 'mr', 'साधा डोसा (संदर्भ पाककृती)'),
    ('dal-butter-oil-reference', 'en', 'Dal (butter-oil reference recipe)'),
    ('dal-butter-oil-reference', 'hi', 'दाल (मक्खन के तेल वाली संदर्भ रेसिपी)'),
    ('dal-butter-oil-reference', 'mr', 'डाळ (बटर ऑइल संदर्भ पाककृती)'),
    ('lentil-curry-reference', 'en', 'Lentil curry (reference recipe)'),
    ('lentil-curry-reference', 'hi', 'मसूर की करी (संदर्भ रेसिपी)'),
    ('lentil-curry-reference', 'mr', 'मसूर डाळ करी (संदर्भ पाककृती)'),
    ('potato-pea-samosa', 'en', 'Potato and pea samosa (reference recipe)'),
    ('potato-pea-samosa', 'hi', 'आलू और मटर का समोसा (संदर्भ रेसिपी)'),
    ('potato-pea-samosa', 'mr', 'बटाटा आणि मटार समोसा (संदर्भ पाककृती)'),
    ('palak-paneer-reference', 'en', 'Palak paneer (USDA reference recipe)'),
    ('palak-paneer-reference', 'hi', 'पालक पनीर (USDA संदर्भ रेसिपी)'),
    ('palak-paneer-reference', 'mr', 'पालक पनीर (USDA संदर्भ पाककृती)'),
    ('chicken-curry-reference', 'en', 'Chicken curry (reference recipe)'),
    ('chicken-curry-reference', 'hi', 'चिकन करी (संदर्भ रेसिपी)'),
    ('chicken-curry-reference', 'mr', 'चिकन करी (संदर्भ पाककृती)')
) as translation(slug, language_code, name)
join public.food_catalog_items as item on item.slug = translation.slug
on conflict (food_id, language_code) do nothing;

insert into public.food_catalog_aliases (food_id, language_code, alias)
select item.id, alias.language_code, alias.alias
from (
  values
    ('chapati-roti-commercial-whole-wheat', 'en', 'chapati'),
    ('chapati-roti-commercial-whole-wheat', 'en', 'chapatti'),
    ('chapati-roti-commercial-whole-wheat', 'en', 'roti'),
    ('chapati-roti-commercial-whole-wheat', 'hi', 'रोटी'),
    ('chapati-roti-commercial-whole-wheat', 'hi', 'चपाती'),
    ('chapati-roti-commercial-whole-wheat', 'mr', 'पोळी'),
    ('chapati-roti-commercial-whole-wheat', 'mr', 'चपाती'),
    ('paratha-commercial-whole-wheat', 'en', 'parantha'),
    ('paratha-commercial-whole-wheat', 'en', 'parota'),
    ('paratha-commercial-whole-wheat', 'hi', 'परांठा'),
    ('paratha-commercial-whole-wheat', 'mr', 'पराठा'),
    ('plain-dosa', 'en', 'dosai'),
    ('plain-dosa', 'en', 'dosha'),
    ('plain-dosa', 'hi', 'डोसा'),
    ('plain-dosa', 'mr', 'डोसा'),
    ('dal-butter-oil-reference', 'en', 'daal'),
    ('dal-butter-oil-reference', 'en', 'dhal'),
    ('dal-butter-oil-reference', 'hi', 'दाल'),
    ('dal-butter-oil-reference', 'mr', 'डाळ'),
    ('lentil-curry-reference', 'en', 'masoor dal'),
    ('lentil-curry-reference', 'en', 'lentil dal'),
    ('lentil-curry-reference', 'hi', 'मसूर दाल'),
    ('lentil-curry-reference', 'mr', 'मसूर डाळ'),
    ('potato-pea-samosa', 'en', 'samosa'),
    ('potato-pea-samosa', 'hi', 'समोसा'),
    ('potato-pea-samosa', 'mr', 'समोसा'),
    ('palak-paneer-reference', 'en', 'palak paneer'),
    ('palak-paneer-reference', 'hi', 'पालक पनीर'),
    ('palak-paneer-reference', 'mr', 'पालक पनीर'),
    ('chicken-curry-reference', 'en', 'chicken curry'),
    ('chicken-curry-reference', 'hi', 'चिकन करी'),
    ('chicken-curry-reference', 'mr', 'चिकन करी')
) as alias(slug, language_code, alias)
join public.food_catalog_items as item on item.slug = alias.slug
on conflict (food_id, language_code, normalized_alias) do nothing;

insert into public.food_catalog_nutrition (
  food_id,
  source_id,
  source_reference,
  data_status,
  source_context,
  energy_kcal_per_100g,
  protein_g_per_100g,
  carbohydrates_g_per_100g,
  fat_g_per_100g,
  fiber_g_per_100g,
  sugars_g_per_100g,
  sodium_mg_per_100g
)
select
  item.id,
  'usda-fdc-fndds-2021-2023-2024-10-31',
  nutrition.source_reference,
  'survey_reference',
  nutrition.source_context,
  nutrition.energy_kcal,
  nutrition.protein_g,
  nutrition.carbohydrates_g,
  nutrition.fat_g,
  nutrition.fiber_g,
  null,
  nutrition.sodium_mg
from (
  values
    (
      'chapati-roti-commercial-whole-wheat',
      '2707713',
      'FNDDS input is a commercially prepared frozen whole-wheat chapatti or roti product; it is not a universal homemade recipe.',
      299.0, 7.85, 46.1, 9.2, 9.7, 298.0
    ),
    (
      'paratha-commercial-whole-wheat',
      '2707715',
      'FNDDS input is a commercially prepared frozen whole-wheat paratha; it is not a universal homemade recipe.',
      326.0, 6.36, 45.4, 13.2, 9.6, 452.0
    ),
    (
      'plain-dosa',
      '2708347',
      'FNDDS reference recipe includes raw lentils, enriched long-grain rice, mustard seed, vegetable oil, water, and salt.',
      210.0, 5.7, 37.0, 4.05, 1.8, 309.0
    ),
    (
      'dal-butter-oil-reference',
      '2707427',
      'FNDDS reference recipe includes cooked lentils, anhydrous butter oil, and table salt.',
      145.0, 8.6, 19.2, 4.31, 7.5, 309.0
    ),
    (
      'lentil-curry-reference',
      '2707431',
      'FNDDS reference recipe includes lentils, chickpeas, vegetables, vegetable oil, curry sauce, and salt.',
      111.0, 3.68, 12.3, 5.65, 3.4, 383.0
    ),
    (
      'potato-pea-samosa',
      '2708730',
      'FNDDS reference recipe includes mashed potatoes, green peas, wheat flour, yogurt, butter, vegetable oil, and salt.',
      310.0, 5.14, 33.2, 17.5, 1.8, 388.0
    ),
    (
      'palak-paneer-reference',
      '2709631',
      'FNDDS reference recipe uses cottage cheese with spinach and other ingredients; it should not be treated as a universal paneer recipe.',
      101.0, 5.42, 4.28, 7.02, 0.9, 242.0
    ),
    (
      'chicken-curry-reference',
      '2706437',
      'FNDDS reference recipe includes chicken, vegetables, vegetable oil, curry sauce, and table salt.',
      107.0, 6.48, 6.54, 6.48, 1.4, 376.0
    )
) as nutrition(
  slug,
  source_reference,
  source_context,
  energy_kcal,
  protein_g,
  carbohydrates_g,
  fat_g,
  fiber_g,
  sodium_mg
)
join public.food_catalog_items as item on item.slug = nutrition.slug
on conflict (food_id, source_id, source_reference) do nothing;

insert into public.food_catalog_servings (
  food_id,
  source_id,
  source_reference,
  name_en,
  name_hi,
  name_mr,
  grams
)
select
  item.id,
  'usda-fdc-fndds-2021-2023-2024-10-31',
  serving.source_reference,
  serving.name_en,
  serving.name_hi,
  serving.name_mr,
  serving.grams
from (
  values
    ('chapati-roti-commercial-whole-wheat', '2707713', '1 small chapati', '1 छोटी चपाती', '1 लहान पोळी', 27.0),
    ('chapati-roti-commercial-whole-wheat', '2707713', '1 medium chapati', '1 मध्यम चपाती', '1 मध्यम पोळी', 40.0),
    ('chapati-roti-commercial-whole-wheat', '2707713', '1 large chapati', '1 बड़ी चपाती', '1 मोठी पोळी', 52.0),
    ('paratha-commercial-whole-wheat', '2707715', '1 paratha', '1 पराठा', '1 पराठा', 70.0),
    ('plain-dosa', '2708347', '1 small dosa', '1 छोटा डोसा', '1 लहान डोसा', 35.0),
    ('plain-dosa', '2708347', '1 medium dosa', '1 मध्यम डोसा', '1 मध्यम डोसा', 80.0),
    ('plain-dosa', '2708347', '1 large dosa', '1 बड़ा डोसा', '1 मोठा डोसा', 155.0),
    ('dal-butter-oil-reference', '2707427', '1 cup', '1 कप', '1 कप', 240.0),
    ('lentil-curry-reference', '2707431', '1 cup', '1 कप', '1 कप', 240.0),
    ('potato-pea-samosa', '2708730', '1 small samosa', '1 छोटा समोसा', '1 लहान समोसा', 25.0),
    ('potato-pea-samosa', '2708730', '1 large samosa', '1 बड़ा समोसा', '1 मोठा समोसा', 100.0),
    ('palak-paneer-reference', '2709631', '1 cup', '1 कप', '1 कप', 200.0),
    ('chicken-curry-reference', '2706437', '1 cup', '1 कप', '1 कप', 240.0)
) as serving(slug, source_reference, name_en, name_hi, name_mr, grams)
join public.food_catalog_items as item on item.slug = serving.slug
on conflict (food_id, source_id, source_reference, name_en) do nothing;
