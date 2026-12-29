-- ID photos and lamination, priced as in the shop's leaflet.
-- A5 photocopying (copy-a5-*) has no price there yet, so it stays closed until the shop sets one.
update prices
set data = jsonb_set(data, '{rates}', '{
	"id-1-6": 70,
	"id-1-12": 90,
	"id-1-next": 60,
	"id-1-5-6": 90,
	"id-1-5-12": 110,
	"id-1-5-next": 80,
	"id-2-6": 110,
	"id-2-12": 130,
	"id-2-next": 90,
	"laminate-a4": 20,
	"laminate-a5": 15,
	"laminate-card": 10
}'::jsonb || (data -> 'rates'));
