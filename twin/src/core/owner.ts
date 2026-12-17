// Owner rule (SPEC 6.3; all three names are fictional): by the country the AI extracts.
// Americas: Maya. Europe and Africa: Tom. Asia-Pacific: Priya. Unknown: Maya.
// Judgment where the SPEC is silent: regions follow the continent (the Middle East and Central Asia count as Asia, so Priya;
// Turkey, Russia, Cyprus, Georgia, Armenia and Azerbaijan count as Europe, so Tom). A country not on a list is unknown, so Maya.
export type Owner = "Maya" | "Tom" | "Priya";

const list = (s: string) => s.split("|").map((x) => x.trim().toLowerCase());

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

const BY_COUNTRY = new Map<string, Owner>();
for (const c of AMERICAS) BY_COUNTRY.set(c, "Maya");
for (const c of EUROPE_AFRICA) BY_COUNTRY.set(c, "Tom");
for (const c of ASIA_PACIFIC) BY_COUNTRY.set(c, "Priya");

export function ownerFor(country: string | null | undefined): Owner {
  if (!country) return "Maya";
  return BY_COUNTRY.get(country.trim().toLowerCase().replace(/\s+/g, " ")) ?? "Maya";
}
