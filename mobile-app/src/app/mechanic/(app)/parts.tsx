import { useEffect, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import * as api from "../../../mechanic/lib/api";
import type { ShopView } from "../../../mechanic/types";
import { Button, ErrorState, Screen } from "../../../mechanic/components/ui";
import { DirectoryIntro, FromJobNote, PartSearch, QuickParts, ResultsHeader, ShopCard, ShopsEmpty, ShopsSkeleton } from "../../../mechanic/components/parts";
import { callNumber, openDirections, openWhatsApp } from "../../../mechanic/lib/media";
import { space } from "../../../mechanic/theme";
import { LOCAL_MODE } from "../../../mechanic/config";

const QUICK = ["clutch plate", "battery", "brake drum", "radiator", "fuel pump", "leaf spring", "alternator"];

export default function SpareParts() {
  const { q: initial } = useLocalSearchParams<{ q?: string }>();
  const [q, setQ] = useState(initial ?? "");
  const [term, setTerm] = useState(initial ?? "");
  const [shops, setShops] = useState<ShopView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [tick, setTick] = useState(0);

  // a part passed from a job (job screen -> "Find shops"): adopt it when the route parameter changes
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) { setSeen(initial); if (initial !== undefined) { setQ(initial); setTerm(initial); setShops(null); setError(null); } }

  useEffect(() => {
    if (!LOCAL_MODE) return;
    let live = true;
    api.searchShops(term).then((s) => { if (live) setShops(s); }, (e) => { if (live) setError((e as Error).message); });
    return () => { live = false; };
  }, [term, tick]);
  const load = () => { setShops(null); setError(null); setTick((t) => t + 1); };

  const search = (v: string) => { setShops(null); setError(null); setTerm(v); setQ(v); };
  const fromJob = !!initial && term === initial;

  // Connected to the server there is no shop directory yet: say so instead of offering a search that cannot find anything.
  if (!LOCAL_MODE) {
    return (
      <Screen>
        <ShopsEmpty title="Spare parts search is not available yet">
          SaarthiMitra does not have a directory of spare-part shops yet, so nothing can be searched here. For now, note the part you need on your job and call a shop you know to check stock.
        </ShopsEmpty>
      </Screen>
    );
  }
  return (
    <Screen>
      <DirectoryIntro />
      <PartSearch value={q} onChange={setQ} onSubmit={() => search(q.trim())} onClear={() => search("")} />
      {fromJob ? <FromJobNote part={term} onClear={() => search("")} /> : <QuickParts options={QUICK} active={term} onPick={search} />}

      {error ? <ErrorState message={error} onRetry={load} /> : !shops ? <ShopsSkeleton /> : shops.length === 0 ? (
        term ? (
          <ShopsEmpty title={`No shops list "${term}"`} action={<Button title="Show all shops" variant="ghost" onPress={() => search("")} />}>
            Try another part name, or show all shops and call one to ask.
          </ShopsEmpty>
        ) : (
          <ShopsEmpty title="No shops in the directory yet">Registered spare-part shops will be listed here once the shop directory is connected.</ShopsEmpty>
        )
      ) : (
        <View style={{ gap: space.md }}>
          <ResultsHeader count={shops.length} term={term} demo={shops.some((s) => s.isSample)} />
          {shops.map((s) => (
            <ShopCard key={s.id} s={s} term={term}
              onCall={() => callNumber(s.phone)}
              onWhatsApp={() => openWhatsApp(s.phone, `Hello, do you have ${term || "a truck spare part"} in stock? - SaarthiMitra mechanic`)}
              onDirections={() => openDirections(s.location.lat, s.location.lng)} />
          ))}
        </View>
      )}
    </Screen>
  );
}
