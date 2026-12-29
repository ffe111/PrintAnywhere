-- A5 photocopying, as priced by the shop.
update prices
set data = jsonb_set(data, '{rates}', '{
	"copy-a5-bw-single": 3,
	"copy-a5-bw-double": 4,
	"copy-a5-color-single": 5,
	"copy-a5-color-double": 6
}'::jsonb || (data -> 'rates'));
