-- ECO-03.002: a FormuLab account can be linked to the person's company IdP subject. Tokens from the IdP
-- sign that person in; the subject is the approver identity the ERP requires on a formula release.
ALTER TABLE users ADD COLUMN idp_subject text;
CREATE UNIQUE INDEX users_idp_subject ON users (company_id, idp_subject) WHERE idp_subject IS NOT NULL;
