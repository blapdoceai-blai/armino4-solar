-- 9 Dec 2026 (Billy): Solo fair-use cap raised from 30 to 100 quotes a month ("let them enjoy the app").
-- claim_quote, price_list_status and open_price_list (migrations 79-81) already read billing_config.solo_quotes_per_month,
-- so only the setting, its column default and the plan texts change. Extra quotes stay ₱150 each.
-- Safe to run more than once. Run after migrations 79-81.

-- ---------------------------------------------------------------- 1. the cap
alter table public.billing_config alter column solo_quotes_per_month set default 100;
update public.billing_config set solo_quotes_per_month = 100 where solo_quotes_per_month is distinct from 100;

-- ---------------------------------------------------------------- 2. plan texts shown on Plan & billing
update public.billing_products set note = '1 user, 100 quotes a month; extra quotes ₱150 each', updated_at = now()
 where code = 'solo_month' and note is distinct from '1 user, 100 quotes a month; extra quotes ₱150 each';
update public.billing_products set note = '1 user, 100 quotes a month; extra quotes ₱150 each; 12 months for the price of 10', updated_at = now()
 where code = 'solo_year' and note is distinct from '1 user, 100 quotes a month; extra quotes ₱150 each; 12 months for the price of 10';
update public.billing_products set note = 'For Solo after the 100 quotes of the month', updated_at = now()
 where code = 'quote_extra_solo' and note is distinct from 'For Solo after the 100 quotes of the month';

-- ---------------------------------------------------------------- 3. verification (all true)
select
  (select solo_quotes_per_month from public.billing_config) = 100 as solo_cap_100,
  (select count(*) from public.billing_products where plan = 'solo' and note like '%100 quotes a month%') = 2 as solo_texts_updated,
  exists (select 1 from public.billing_products where code = 'quote_extra_solo' and note like '%100 quotes%' and price_php = 150) as extra_quote_text_updated;
