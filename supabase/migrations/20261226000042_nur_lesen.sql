-- Fremde Völker und Stockkarten sind auch für Global Admins nur lesbar. Das Leserecht kommt aus den Regeln
-- „Admins lesen …“ (private.admin_of_user gilt auch für Global Admins). Eigene Völker und Völker, bei denen
-- jemand sie als Mitarbeitende verbunden hat, laufen über die dortigen Regeln weiter.
drop policy "Global Admins verwalten Völker" on public.colonies;
drop policy "Global Admins verwalten Durchsichten" on public.hive_inspections;
drop policy "Global Admins verwalten Ernten" on public.honey_harvests;
drop policy "Global Admins verwalten" on public.mite_counts;
drop policy "Global Admins verwalten" on public.mite_treatments;
drop policy "Global Admins verwalten" on public.queen_changes;
drop policy "Global Admins verwalten" on public.brood_traps;
drop policy "Global Admins löschen Stockkartenfotos" on storage.objects;
drop policy "Global Admins laden Stockkartenfotos hoch" on storage.objects;
