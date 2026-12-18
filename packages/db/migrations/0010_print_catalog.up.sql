CREATE TABLE IF NOT EXISTS print_sizes (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  key text NOT NULL UNIQUE,
  label text NOT NULL,
  display_name text NOT NULL,
  trim_width_mm double precision NOT NULL,
  trim_height_mm double precision NOT NULL,
  orientation text NOT NULL,
  aspect_class text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  marketing_label text NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT true,
  bleed_mm double precision NOT NULL DEFAULT 3,
  safe_mm double precision NOT NULL DEFAULT 5,
  gutter_mm double precision NOT NULL DEFAULT 10,
  gutter_safe_mm jsonb NOT NULL DEFAULT '{}'::jsonb,
  allowed_bindings jsonb NOT NULL DEFAULT '[]'::jsonb,
  binding_limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  spine_width_mm_by_binding jsonb NOT NULL DEFAULT '{}'::jsonb,
  cover_turn_in_mm double precision NOT NULL DEFAULT 18,
  board_overhang_mm double precision NOT NULL DEFAULT 18,
  price_factor double precision NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS print_equipment (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  key text NOT NULL UNIQUE,
  name text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'planned',
  max_width_mm double precision,
  max_height_mm double precision,
  min_width_mm double precision,
  min_height_mm double precision,
  margin_mm double precision NOT NULL DEFAULT 0,
  borderless boolean NOT NULL DEFAULT false,
  rotation_allowed boolean NOT NULL DEFAULT true,
  duplex boolean NOT NULL DEFAULT false,
  paper_min_gsm double precision,
  paper_max_gsm double precision,
  notes text NOT NULL DEFAULT '',
  cost_factor double precision NOT NULL DEFAULT 1,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS print_combinations (
  id uuid PRIMARY KEY DEFAULT luma_uuidv7(),
  size_key text NOT NULL,
  binding_key text NOT NULL,
  cover_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS print_combinations_unique
  ON print_combinations (size_key, binding_key, cover_key);

ALTER TABLE project_product_configs
  ADD COLUMN IF NOT EXISTS size_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS production_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Backfill existing projects with the catalog values in force at migration time.
UPDATE project_product_configs ppc
SET size_snapshot = jsonb_build_object(
  'key', ppc.size_key,
  'label', CASE ppc.size_key
    WHEN '20x20' THEN '20 × 20 cm'
    WHEN '8x10' THEN '8 × 10 in'
    WHEN 'a5' THEN 'A5 portrait'
    WHEN 'a4' THEN 'A4 portrait'
    ELSE ppc.size_key
  END,
  'trimWidthMm', CASE ppc.size_key WHEN '20x20' THEN 200 WHEN '8x10' THEN 203.2 WHEN 'a5' THEN 148 WHEN 'a4' THEN 210 ELSE 200 END,
  'trimHeightMm', CASE ppc.size_key WHEN '20x20' THEN 200 WHEN '8x10' THEN 254 WHEN 'a5' THEN 210 WHEN 'a4' THEN 297 ELSE 200 END,
  'bleedMm', 3,
  'safeMm', 5,
  'gutterMm', 10,
  'coverTurnInMm', 12,
  'boardOverhangMm', 12,
  'snapshotVersion', 1
)
WHERE ppc.size_snapshot = '{}'::jsonb;

COMMENT ON TABLE print_sizes IS 'Admin-managed trim sizes, safe margins, binding rules and price factors.';
COMMENT ON TABLE print_equipment IS 'Printers and finishing equipment; empty/null limits mean not checked.';
COMMENT ON TABLE print_combinations IS 'Admin enable switches per size × binding × cover; newly printable combinations are never auto-enabled.';

-- Seed catalog, equipment and initial matrix switches.
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('20x20','20 × 20 cm','20 × 20 cm',200,200,'square','square',10,'Classic square',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,1) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('8x10','8 × 10 in','8 × 10 in',203.2,254,'portrait','portrait-standard',20,'Classic portrait',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,1.1) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('a5','A5 portrait','A5 portrait',148,210,'portrait','portrait-standard',30,'Pocket story',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,0.9) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('a4','A4 portrait','A4 portrait',210,297,'portrait','portrait-standard',40,'Everyday album',true,3,5,10,'{"layflat":10,"hardcover":10}'::jsonb,'["layflat","hardcover"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,1.2) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('15x25','15 × 25 cm','15 × 25 cm',150,250,'portrait','portrait-tall',50,'Tall story',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,1) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('20x28','20 × 28 cm','20 × 28 cm',200,280,'portrait','portrait-standard',60,'Studio portrait',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,1.15) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('27x27','27 × 27 cm','27 × 27 cm',270,270,'square','square',70,'Gallery square',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,1.35) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('28x20','28 × 20 cm','28 × 20 cm',280,200,'landscape','landscape-standard',80,'Wide story',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,1.2) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('25x15','25 × 15 cm','25 × 15 cm',250,150,'landscape','landscape-wide',90,'Cinematic wide',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,1.05) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('a5-landscape','A5 landscape','A5 landscape',210,148,'landscape','landscape-standard',100,'Pocket landscape',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,0.95) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('a4-landscape','A4 landscape','A4 landscape',297,210,'landscape','landscape-standard',110,'Everyday landscape',true,3,5,10,'{"layflat":10,"hardcover":10}'::jsonb,'["layflat","hardcover"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,1.25) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('a3-landscape','A3 landscape','A3 landscape',420,297,'landscape','landscape-standard',120,'Statement landscape',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,1.8) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('a3','A3 portrait','A3 portrait',297,420,'portrait','portrait-tall',130,'Statement portrait',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,1.75) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('40x40','40 × 40 cm','40 × 40 cm',400,400,'square','square',140,'Collector square',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,2.4) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_sizes (key,label,display_name,trim_width_mm,trim_height_mm,orientation,aspect_class,sort_order,marketing_label,enabled,bleed_mm,safe_mm,gutter_mm,gutter_safe_mm,allowed_bindings,binding_limits,spine_width_mm_by_binding,cover_turn_in_mm,board_overhang_mm,price_factor) VALUES ('40x30','40 × 30 cm','40 × 30 cm',400,300,'landscape','landscape-standard',150,'Collector landscape',true,3,5,10,'{"layflat":10,"hardcover":10,"wireo":8}'::jsonb,'["layflat","hardcover","wireo"]'::jsonb,'{"layflat":{"minPages":20,"maxPages":120,"pageStep":2,"pageModel":"spreads"},"hardcover":{"minPages":24,"maxPages":200,"pageStep":2,"pageModel":"pairs"},"wireo":{"minPages":20,"maxPages":120,"pageStep":1,"pageModel":"single"}}'::jsonb,'{"layflat":10,"hardcover":10,"wireo":0}'::jsonb,18,18,2.2) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_equipment (key,name,kind,status,max_width_mm,max_height_mm,min_width_mm,min_height_mm,margin_mm,borderless,rotation_allowed,duplex,paper_min_gsm,paper_max_gsm,notes,cost_factor,sort_order) VALUES ('epson-l18050','Epson L18050','sheet-fed','in_service',329,483,0,0,0,true,true,false,80,300,'Studio A3+ photo printer.',1,10) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_equipment (key,name,kind,status,max_width_mm,max_height_mm,min_width_mm,min_height_mm,margin_mm,borderless,rotation_allowed,duplex,paper_min_gsm,paper_max_gsm,notes,cost_factor,sort_order) VALUES ('outsourced-print-partner','Outsourced print partner','outsourced','planned',NULL,NULL,0,0,0,true,true,false,NULL,NULL,'Disabled until the owner approves partner pricing.',1.4,20) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_equipment (key,name,kind,status,max_width_mm,max_height_mm,min_width_mm,min_height_mm,margin_mm,borderless,rotation_allowed,duplex,paper_min_gsm,paper_max_gsm,notes,cost_factor,sort_order) VALUES ('finishing-guillotine','Guillotine cutter','guillotine','planned',NULL,NULL,NULL,NULL,0,true,true,false,NULL,NULL,'Maximum cut length is not checked until a limit is entered.',1,30) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_equipment (key,name,kind,status,max_width_mm,max_height_mm,min_width_mm,min_height_mm,margin_mm,borderless,rotation_allowed,duplex,paper_min_gsm,paper_max_gsm,notes,cost_factor,sort_order) VALUES ('finishing-laminator','Laminator','laminator','planned',NULL,NULL,NULL,NULL,0,true,true,false,NULL,NULL,'Maximum width is not checked until a limit is entered.',1,40) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_equipment (key,name,kind,status,max_width_mm,max_height_mm,min_width_mm,min_height_mm,margin_mm,borderless,rotation_allowed,duplex,paper_min_gsm,paper_max_gsm,notes,cost_factor,sort_order) VALUES ('finishing-book-press','Book press','book-press','planned',NULL,NULL,NULL,NULL,0,true,true,false,NULL,NULL,'Maximum press size is not checked until limits are entered.',1,50) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_equipment (key,name,kind,status,max_width_mm,max_height_mm,min_width_mm,min_height_mm,margin_mm,borderless,rotation_allowed,duplex,paper_min_gsm,paper_max_gsm,notes,cost_factor,sort_order) VALUES ('finishing-wireo','Wire-O binder','wire-o-binder','planned',NULL,NULL,NULL,NULL,0,true,true,false,NULL,NULL,'Maximum bind length is not checked until a limit is entered.',1,60) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_equipment (key,name,kind,status,max_width_mm,max_height_mm,min_width_mm,min_height_mm,margin_mm,borderless,rotation_allowed,duplex,paper_min_gsm,paper_max_gsm,notes,cost_factor,sort_order) VALUES ('finishing-case-maker','Hardcover case-maker','case-maker','planned',NULL,NULL,NULL,NULL,0,true,true,false,NULL,NULL,'Maximum board size is not checked until limits are entered.',1,70) ON CONFLICT (key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x20','layflat','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x20','layflat','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x20','hardcover','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x20','hardcover','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x20','hardcover','linen',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x20','wireo','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('8x10','layflat','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('8x10','layflat','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('8x10','hardcover','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('8x10','hardcover','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('8x10','hardcover','linen',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('8x10','wireo','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5','layflat','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5','layflat','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5','hardcover','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5','hardcover','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5','hardcover','linen',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5','wireo','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a4','layflat','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a4','layflat','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a4','hardcover','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a4','hardcover','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a4','hardcover','linen',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('15x25','layflat','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('15x25','layflat','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('15x25','hardcover','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('15x25','hardcover','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('15x25','hardcover','linen',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('15x25','wireo','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x28','layflat','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x28','layflat','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x28','hardcover','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x28','hardcover','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x28','hardcover','linen',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('20x28','wireo','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('27x27','layflat','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('27x27','layflat','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('27x27','hardcover','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('27x27','hardcover','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('27x27','hardcover','linen',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('27x27','wireo','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('28x20','layflat','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('28x20','layflat','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('28x20','hardcover','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('28x20','hardcover','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('28x20','hardcover','linen',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('28x20','wireo','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('25x15','layflat','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('25x15','layflat','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('25x15','hardcover','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('25x15','hardcover','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('25x15','hardcover','linen',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('25x15','wireo','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5-landscape','layflat','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5-landscape','layflat','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5-landscape','hardcover','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5-landscape','hardcover','photo-wrap',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5-landscape','hardcover','linen',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a5-landscape','wireo','softcover',true) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a4-landscape','layflat','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a4-landscape','layflat','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a4-landscape','hardcover','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a4-landscape','hardcover','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a4-landscape','hardcover','linen',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3-landscape','layflat','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3-landscape','layflat','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3-landscape','hardcover','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3-landscape','hardcover','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3-landscape','hardcover','linen',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3-landscape','wireo','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3','layflat','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3','layflat','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3','hardcover','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3','hardcover','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3','hardcover','linen',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('a3','wireo','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x40','layflat','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x40','layflat','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x40','hardcover','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x40','hardcover','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x40','hardcover','linen',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x40','wireo','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x30','layflat','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x30','layflat','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x30','hardcover','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x30','hardcover','photo-wrap',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x30','hardcover','linen',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
INSERT INTO print_combinations (size_key,binding_key,cover_key,enabled) VALUES ('40x30','wireo','softcover',false) ON CONFLICT (size_key,binding_key,cover_key) DO NOTHING;
