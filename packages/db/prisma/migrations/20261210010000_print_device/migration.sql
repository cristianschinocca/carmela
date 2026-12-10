ALTER TABLE shared_print_settings ADD COLUMN device_actor_id TEXT;
ALTER TABLE shared_print_settings ADD COLUMN device_token_hash CHAR(64);
ALTER TABLE shared_print_settings ADD CONSTRAINT shared_print_device_check CHECK ((device_actor_id IS NULL) = (device_token_hash IS NULL));
