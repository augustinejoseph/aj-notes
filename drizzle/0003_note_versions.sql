CREATE TABLE note_versions (LIKE folders INCLUDING ALL);
ALTER TABLE note_versions ADD FOREIGN KEY (owner) REFERENCES users(id);
