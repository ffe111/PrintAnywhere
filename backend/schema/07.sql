-- Photocopying has its own prices, which the shop can edit like the others.
update prices
set data = jsonb_set(data, '{rates}', '{
	"copy-a4-bw-single": 2,
	"copy-a4-bw-double": 3,
	"copy-a4-color-single": 5,
	"copy-a4-color-double": 7
}'::jsonb || (data -> 'rates'));
