// Owner by region (SPEC 6.3). The country comes from what the AI read in the message, never from the email address.
// Americas -> ownerAmericas, Europe and Africa -> ownerEuropeAfrica, Asia-Pacific -> ownerAsiaPacific, anything else -> ownerDefault.
// The three lists are copied from twin/src/core/owner.ts (the live demo is the source) and tests/test_owner_parity.py fails if they drift.
// Judgment where the SPEC is silent: regions follow the continent. The Middle East and Central Asia count as Asia-Pacific; Turkey, Russia, Cyprus, Georgia, Armenia and Azerbaijan count as Europe and Africa.
const list = (s) => s.split("|").map((x) => x.trim().toLowerCase());

const AMERICAS = list(
  "united states|united states of america|usa|us|u.s.|u.s.a.|america|canada|mexico|brazil|brasil|argentina|chile|colombia|peru|venezuela|ecuador|bolivia|paraguay|uruguay|guyana|suriname|" +
    "costa rica|panama|guatemala|honduras|el salvador|nicaragua|belize|cuba|jamaica|haiti|dominican republic|puerto rico|bahamas|barbados|trinidad and tobago|greenland",
);
const EUROPE_AFRICA = list(
  "united kingdom|uk|u.k.|great britain|britain|england|scotland|wales|northern ireland|ireland|germany|france|spain|portugal|italy|netherlands|the netherlands|holland|belgium|luxembourg|switzerland|austria|" +
    "poland|czechia|czech republic|slovakia|hungary|romania|bulgaria|greece|croatia|slovenia|serbia|bosnia and herzegovina|north macedonia|albania|montenegro|kosovo|sweden|norway|denmark|finland|iceland|estonia|latvia|lithuania|" +
    "ukraine|belarus|moldova|malta|cyprus|russia|turkey|turkiye|georgia|armenia|azerbaijan|" +
    "nigeria|kenya|south africa|egypt|morocco|algeria|tunisia|libya|ghana|ethiopia|tanzania|uganda|rwanda|senegal|ivory coast|cote d'ivoire|cameroon|zambia|zimbabwe|botswana|namibia|mozambique|angola|mauritius|sudan|dr congo|democratic republic of the congo",
);
const ASIA_PACIFIC = list(
  "india|singapore|australia|new zealand|philippines|japan|china|hong kong|taiwan|south korea|korea|north korea|vietnam|thailand|malaysia|indonesia|cambodia|laos|myanmar|brunei|bangladesh|pakistan|sri lanka|nepal|bhutan|maldives|mongolia|" +
    "fiji|papua new guinea|samoa|tonga|kazakhstan|uzbekistan|kyrgyzstan|tajikistan|turkmenistan|" +
    "united arab emirates|uae|saudi arabia|qatar|kuwait|bahrain|oman|israel|jordan|lebanon|iraq|iran|yemen|syria",
);

const BY_COUNTRY = new Map();
for (const c of AMERICAS) BY_COUNTRY.set(c, 'americas');
for (const c of EUROPE_AFRICA) BY_COUNTRY.set(c, 'europeAfrica');
for (const c of ASIA_PACIFIC) BY_COUNTRY.set(c, 'asiaPacific');
function ownerFor(country, s) {
  if (!country) return s.ownerDefault;
  const r = BY_COUNTRY.get(String(country).trim().toLowerCase().replace(/\s+/g, ' '));
  if (r === 'americas') return s.ownerAmericas;
  if (r === 'europeAfrica') return s.ownerEuropeAfrica;
  if (r === 'asiaPacific') return s.ownerAsiaPacific;
  return s.ownerDefault;
}
