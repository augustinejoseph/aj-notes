CREATE TABLE loan_people (LIKE folders INCLUDING ALL);
ALTER TABLE loan_people ADD FOREIGN KEY (owner) REFERENCES users(id);
CREATE TABLE loans (LIKE folders INCLUDING ALL);
ALTER TABLE loans ADD FOREIGN KEY (owner) REFERENCES users(id);
CREATE TABLE loan_events (LIKE folders INCLUDING ALL);
ALTER TABLE loan_events ADD FOREIGN KEY (owner) REFERENCES users(id);
CREATE UNIQUE INDEX loan_people_owner_name ON loan_people(owner, lower(btrim(data->>'name')));
CREATE INDEX loans_owner ON loans(owner);
CREATE INDEX loan_events_loan ON loan_events(owner, (data->>'loanId'));
