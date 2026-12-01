ALTER TABLE users
    ADD COLUMN apple_subject_hash VARCHAR(64) UNIQUE,
    ADD COLUMN email VARCHAR(254);

ALTER TABLE provider_sign_ins
    ADD COLUMN email VARCHAR(254);
