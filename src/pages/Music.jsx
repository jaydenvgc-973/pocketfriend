import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { ArrowLeft, Radio, Music2, Loader2, Trash2, Pencil } from "lucide-react";
import MusicAddForm from "@/components/music/MusicAddForm";
import MusicEntryEditor from "@/components/music/MusicEntryEditor";
import { Button } from "@/components/ui/button";
import { useRadioPlayer } from "@/lib/RadioPlayerContext";

/**
 * Music — one music ecosystem, two availabilities.
 *
 * The official catalog is the collective one: every account hears it on the radio, and only
 * the two authorized administrative accounts can add to it. Personal music belongs to the
 * account that added it and never reaches the collective catalog or the collective radio.
 *
 * Externally shared music in Chat, Text and Watch Party is untouched: a link shared there
 * does not become a catalog entry, and this page never changes it.
 */
const OFFICIAL_CATALOG_ADMINS = ["murqart@gmail.com", "adobevgc@gmail.com"];

export default function Music() {
  const navigate = useNavigate();
  const [me, setMe] = useState(null);
  const [characters, setCharacters] = useState([]);
  const [official, setOfficial] = useState([]);
  const [personal, setPersonal] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const radio = useRadioPlayer();

  const load = async () => {
    const user = await base44.auth.me().catch(() => null);
    setMe(user);
    // The two authorized administrative accounts manage one shared catalog, so their
    // character picker reaches every established character, not only their own account's.
    const isCatalogAdmin = !!user && OFFICIAL_CATALOG_ADMINS.includes(String(user.email || "").toLowerCase());
    const [officialEntries, myEntries, myCharacters, allCharacters] = await Promise.all([
      base44.entities.MusicCatalogEntry.filter({ is_official: true }, "-created_date", 100).catch(() => []),
      user ? base44.entities.MusicCatalogEntry.filter({ owner_email: user.email, is_official: false }, "-created_date", 100).catch(() => []) : [],
      user ? base44.entities.Character.filter({ owner_email: user.email }, "name", 200).catch(() => []) : [],
      isCatalogAdmin ? base44.entities.Character.list("name", 400).catch(() => []) : [],
    ]);
    const pickable = Array.from(
      new Map([...(myCharacters || []), ...(allCharacters || [])].filter(Boolean).map((c) => [c.id, c])).values(),
    );
    setOfficial(officialEntries);
    setPersonal(myEntries);
    setCharacters(pickable.filter((c) => c.life_status !== "deceased"));
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const isAdmin = !!me && OFFICIAL_CATALOG_ADMINS.includes(String(me.email || "").toLowerCase());

  const remove = async (entry) => {
    await base44.functions.invoke("manageMusicCatalog", { action: "delete", id: entry.id }).catch(() => null);
    setPersonal((current) => current.filter((e) => e.id !== entry.id));
    setOfficial((current) => current.filter((e) => e.id !== entry.id));
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="sticky top-0 z-20 bg-background/85 backdrop-blur-xl border-b border-border px-3 py-2.5 flex items-center gap-2">
        <button onClick={() => navigate(-1)} className="text-muted-foreground hover:text-foreground" title="Back">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <Music2 className="w-4 h-4 text-primary" />
        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-bold text-foreground">Music &amp; Radio</h1>
          <p className="text-[10px] text-muted-foreground">{official.length} in the collective catalog</p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="p-3 space-y-4 max-w-2xl mx-auto">
          {/* The radio itself lives above every page, so it keeps playing when this page is
              left and can be minimized and expanded without restarting the song. */}
          <Button className="w-full rounded-xl" onClick={() => radio?.openRadio?.(official)} disabled={official.length === 0}>
            <Radio className="w-4 h-4 mr-1.5" /> {radio?.active ? "Show DiGi Radio" : "Play DiGi Radio"}
          </Button>

          <section className="space-y-2">
            <div className="flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-primary" />
              <h2 className="text-xs font-bold text-foreground uppercase tracking-wide">Official catalog</h2>
            </div>
            {isAdmin ? (
              <MusicAddForm isOfficial characters={characters} onAdded={(entry) => setOfficial((current) => [entry, ...current])} />
            ) : (
              <p className="text-[10px] text-muted-foreground">
                The official catalog is managed by the two authorized administrative accounts.
              </p>
            )}
            {official.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">The catalog is empty.</p>
            ) : (
              <div className="space-y-1">
                {official.map((entry) => (
                  <div key={entry.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-card border border-border">
                    {entry.cover_image_url ? (
                      <img src={entry.cover_image_url} alt="" className="w-8 h-8 rounded-md object-cover border border-border flex-shrink-0" />
                    ) : (
                      <Music2 className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-foreground truncate">{entry.title}</p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {entry.artist_name}{entry.genre ? ` · ${entry.genre}` : ""}
                      </p>
                    </div>
                    {isAdmin && (
                      <>
                        <button onClick={() => setEditing(entry)} title="Song information" className="text-muted-foreground hover:text-foreground">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => remove(entry)} title="Remove" className="text-muted-foreground hover:text-destructive">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {editing && (
            <MusicEntryEditor
              // Keyed by the recording's own id: opening a different recording starts a new
              // editor, so one entry's information can never stay on screen under another's
              // id and be saved onto it.
              key={editing.id}
              entry={editing}
              characters={characters}
              onCancel={() => setEditing(null)}
              onSaved={(updated) => {
                setOfficial((current) => current.map((e) => (e.id === updated.id ? updated : e)));
                setPersonal((current) => current.map((e) => (e.id === updated.id ? updated : e)));
                setEditing(null);
              }}
            />
          )}

          <section className="space-y-2">
            <div className="flex items-center gap-1.5">
              <Music2 className="w-3.5 h-3.5 text-primary" />
              <h2 className="text-xs font-bold text-foreground uppercase tracking-wide">My music</h2>
            </div>
            <MusicAddForm characters={characters} onAdded={(entry) => setPersonal((current) => [entry, ...current])} />
            <p className="text-[10px] text-muted-foreground">
              Personal music stays in your account. It is never added to the collective catalog or the collective radio.
            </p>
            {personal.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">You have not added any music yet.</p>
            ) : (
              <div className="space-y-1">
                {personal.map((entry) => (
                  <div key={entry.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-card border border-border">
                    {entry.cover_image_url ? (
                      <img src={entry.cover_image_url} alt="" className="w-8 h-8 rounded-md object-cover border border-border flex-shrink-0" />
                    ) : (
                      <Music2 className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-foreground truncate">{entry.title}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{entry.artist_name}</p>
                    </div>
                    <button onClick={() => remove(entry)} title="Remove" className="text-muted-foreground hover:text-destructive">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}