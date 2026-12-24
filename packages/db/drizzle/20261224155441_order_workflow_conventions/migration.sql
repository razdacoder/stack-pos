-- Spec 0007: makes the new approved_by_user_id foreign key deferrable, like every other (spec 0003).
SELECT stackpos_apply_conventions();
