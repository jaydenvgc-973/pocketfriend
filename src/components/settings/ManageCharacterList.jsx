import { useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { Trash2, MoreVertical, ChevronDown } from 'lucide-react';
import CharacterAvatar from '@/components/chat/CharacterAvatar';
import ConfirmDeleteDialog from '@/components/common/ConfirmDeleteDialog';

const ADMIN_EMAIL = 'murqart@gmail.com';

const KNOWN_TYPES = ['active_created_character', 'npc_fictitious', 'npc_family_member', 'npc_regular'];

/**
 * ManageCharacterList — every character on this account, in the established classification
 * order, each category its own expandable section.
 *
 * A character keeps the classification its record carries. Test eligibility is a separate
 * fact: a Test Character stays in its own type section AND is listed under Test Characters,
 * because the toggle never reclassifies anybody. Untyped and Test Characters are never
 * merged into one section.
 */
export default function ManageCharacterList({ characters: propCharacters, currentUser: propUser, userSettings: propSettings }) {
  const queryClient = useQueryClient();
  const [expandedMenu, setExpandedMenu] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  // A group the user has opened or closed themselves; the rest follow the defaults below.
  const [overrides, setOverrides] = useState({});

  const { data: fetchedUser } = useQuery({
    queryKey: ['user'],
    queryFn: () => base44.auth.me(),
    enabled: !propUser,
  });
  const currentUser = propUser || fetchedUser;

  const { data: fetchedSettings = {} } = useQuery({
    queryKey: ['userSettings', currentUser?.email],
    queryFn: () => currentUser?.email
      ? base44.entities.UserSettings.filter({ owner_email: currentUser.email }).then(list => list[0] || {})
      : {},
    enabled: !!currentUser?.email && !propSettings,
  });
  const userSettings = propSettings || fetchedSettings;

  const isAdmin = currentUser?.email === ADMIN_EMAIL;

  const { data: fetchedCharacters = [] } = useQuery({
    queryKey: ['all-characters', currentUser?.email],
    queryFn: () => {
      if (!currentUser?.email) return [];
      return base44.entities.Character.filter({ owner_email: currentUser.email }, '-created_date', 200);
    },
    enabled: !!currentUser?.email && !propCharacters,
  });
  const characters = propCharacters || fetchedCharacters;

  const deleteMutation = useMutation({
    mutationFn: async (character) => base44.entities.Character.delete(character.id),
    onSuccess: () => {
      setPendingDelete(null);
      queryClient.invalidateQueries({ queryKey: ['all-characters', currentUser?.email] });
      queryClient.invalidateQueries({ queryKey: ['characters', currentUser?.email] });
      queryClient.invalidateQueries({ queryKey: ['npc-characters', currentUser?.id] });
    },
  });

  const userWorldName = userSettings?.fictional_world_name || currentUser?.full_name || 'You';
  const userAvatar = currentUser?.generated_avatar_urls?.[0] || currentUser?.avatar_url || userSettings?.generated_avatar_urls?.[0] || null;
  const userItem = currentUser ? { type: 'user', data: { ...currentUser, worldName: userWorldName, avatar_url: userAvatar } } : null;

  const alpha = (a, b) => (a.name || '').localeCompare(b.name || '');

  const isLiveRecord = (c) =>
    c.status !== 'merged' && (c.status !== 'deleted' || c.is_test_character === true);

  const inTypeSection = (c, type) =>
    c.character_type === type && isLiveRecord(c) && (c.status === 'active' || c.is_test_character === true);

  const activeChars = characters.filter(c => inTypeSection(c, 'active_created_character')).sort(alpha);
  const npcRegular = characters.filter(c => inTypeSection(c, 'npc_regular')).sort(alpha);
  const npcFictitious = characters.filter(c => inTypeSection(c, 'npc_fictitious')).sort(alpha);
  const npcFamily = characters.filter(c => inTypeSection(c, 'npc_family_member')).sort(alpha);

  // Test eligibility, on its own: any live record flagged as a Test Character, whatever
  // classification it carries.
  const testCharacters = characters.filter(c =>
    c.is_test_character === true && isLiveRecord(c) && c.status !== 'moved_away'
  ).sort(alpha);

  // Records whose type this build does not recognise. A Test Character is never counted
  // here — it has its own section.
  const untyped = characters.filter(c =>
    isLiveRecord(c) &&
    c.status !== 'moved_away' &&
    c.is_test_character !== true &&
    !KNOWN_TYPES.includes(c.character_type)
  ).sort(alpha);

  const movedAway = characters.filter(c => c.status === 'moved_away').sort(alpha);

  const sections = [
    { key: 'you', title: 'You', items: userItem ? [userItem] : [], dot: 'bg-primary' },
    { key: 'active', title: 'Active Created Characters', items: activeChars.map(c => ({ type: 'character', data: c })), dot: 'bg-green-400' },
    { key: 'npc_regular', title: 'NPC Regular', items: npcRegular.map(c => ({ type: 'character', data: c })), dot: 'bg-teal-400' },
    { key: 'npc_fictitious', title: 'NPC Fictitious', items: npcFictitious.map(c => ({ type: 'character', data: c })), dot: 'bg-purple-400' },
    { key: 'npc_family', title: 'NPC Family Member', items: npcFamily.map(c => ({ type: 'character', data: c })), dot: 'bg-blue-400' },
    { key: 'test', title: 'Test Characters', items: testCharacters.map(c => ({ type: 'character', data: c })), dot: 'bg-amber-400' },
    { key: 'untyped', title: 'Untyped', items: untyped.map(c => ({ type: 'character', data: c })), dot: 'bg-zinc-400' },
    { key: 'moved_away', title: 'Moved Away', items: movedAway.map(c => ({ type: 'character', data: c })), dot: 'bg-orange-400' },
  ];

  const isOpen = (key) => (key in overrides ? overrides[key] : (key === 'you' || key === 'active'));
  const toggle = (key) => setOverrides(prev => ({ ...prev, [key]: !isOpen(key) }));

  return (
    <div className="divide-y divide-border/70">
      {sections.map(section => {
        const open = isOpen(section.key);
        return (
          <div key={section.key}>
            <button
              type="button"
              onClick={() => toggle(section.key)}
              aria-expanded={open}
              className="w-full flex items-center gap-2.5 px-3.5 py-3 min-h-[52px] text-left hover:bg-secondary/30 transition-colors"
            >
              <span className={`w-2 h-2 rounded-full flex-shrink-0 ${section.dot}`} />
              <span className="text-sm font-medium text-foreground flex-1 min-w-0 truncate">{section.title}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{section.items.length}</span>
              <ChevronDown className={`w-4 h-4 text-muted-foreground flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>

            <AnimatePresence initial={false}>
              {open && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="overflow-hidden"
                >
                  <div className="px-3.5 pb-3 space-y-2">
                    {section.items.length === 0 ? (
                      <p className="text-xs text-muted-foreground py-1">None in this category.</p>
                    ) : section.items.map((item) => {
                      const itemData = item.data;
                      const itemName = item.type === 'user' ? (itemData.full_name || 'You') : itemData.name;
                      const itemId = item.type === 'user' ? 'user' : itemData.id;

                      return (
                        <div key={itemId} className="rounded-xl border border-border bg-secondary/30 p-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 flex-1 min-w-0">
                            {item.type === 'user' ? (
                              itemData?.avatar_url ? (
                                <img src={itemData.avatar_url} alt={itemName} className="w-8 h-8 rounded-full flex-shrink-0 object-cover" />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0">
                                  <span className="text-xs font-semibold text-primary">{(itemName?.[0] || '?').toUpperCase()}</span>
                                </div>
                              )
                            ) : (
                              <div className="flex-shrink-0">
                                <CharacterAvatar character={itemData} size="sm" />
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-foreground truncate">
                                {item.type === 'user' ? (itemData.worldName || itemData.full_name) : itemName}
                              </p>
                              {item.type === 'character' && itemData.is_test_character === true && (
                                <p className="text-[10px] text-amber-400">Test Character</p>
                              )}
                              {item.type === 'character' && isAdmin && itemData.owner_email && (
                                <p className="text-[10px] text-muted-foreground/70 truncate">{itemData.owner_email}</p>
                              )}
                            </div>
                          </div>

                          {item.type === 'character' && (
                            <div className="relative flex-shrink-0">
                              <button
                                type="button"
                                aria-label={`Actions for ${itemName}`}
                                onClick={() => setExpandedMenu(expandedMenu === itemId ? null : itemId)}
                                className="w-9 h-9 flex items-center justify-center text-muted-foreground hover:text-foreground rounded-lg transition-colors"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>
                              {expandedMenu === itemId && (
                                <div className="absolute right-0 top-9 bg-card border border-border rounded-lg shadow-lg z-10">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setExpandedMenu(null);
                                      setPendingDelete(itemData);
                                    }}
                                    className="text-left px-3 py-2 text-xs text-destructive hover:bg-destructive/10 rounded-lg flex items-center gap-2 whitespace-nowrap"
                                  >
                                    <Trash2 className="w-3 h-3" /> Delete
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}

      <ConfirmDeleteDialog
        open={!!pendingDelete}
        title={`Delete ${pendingDelete?.name || 'this character'}?`}
        message={pendingDelete?.is_test_character === true
          ? "This permanently removes this Test Character's record. It will no longer appear in any list in Pocketfriend."
          : "This permanently deletes this character. This cannot be undone."}
        busy={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}