CREATE TABLE people (LIKE folders INCLUDING ALL);
ALTER TABLE people ADD FOREIGN KEY (owner) REFERENCES users(id);
CREATE TABLE expenses (LIKE folders INCLUDING ALL);
ALTER TABLE expenses ADD FOREIGN KEY (owner) REFERENCES users(id);
CREATE TABLE expense_events (LIKE folders INCLUDING ALL);
ALTER TABLE expense_events ADD FOREIGN KEY (owner) REFERENCES users(id);
CREATE INDEX expenses_owner ON expenses(owner);
CREATE INDEX expense_events_entry ON expense_events(owner, (data->>'entryId'));
CREATE UNIQUE INDEX people_owner_name ON people(owner, lower(btrim(data->>'name')));
