alter table public.feedback_submissions
  add constraint feedback_submissions_message_length_check
  check (char_length(message) <= 4000);

alter table public.feedback_submissions
  add constraint feedback_submissions_app_version_length_check
  check (char_length(app_version) <= 64);

alter table public.feedback_submissions
  add constraint feedback_submissions_locale_length_check
  check (char_length(locale) <= 16);

alter table public.feedback_submissions
  add constraint feedback_submissions_email_length_check
  check (email is null or char_length(email) <= 320);

alter table public.feedback_submissions
  add constraint feedback_submissions_source_check
  check (source in ('web_form', 'ios_form', 'manual_import'));

alter table public.feedback_submissions
  add constraint feedback_submissions_metadata_size_check
  check (pg_column_size(metadata) <= 24576);
