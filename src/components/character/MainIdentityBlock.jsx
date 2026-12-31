import React from "react";
import { format } from "date-fns";
import { User } from "lucide-react";
import { parseBirthday } from "@/lib/characterAgeSystem";
import HousingStatusField from "@/components/character/HousingStatusField";
import HomeLocationField from "@/components/character/HomeLocationField";
import RelationshipStatusRow from "@/components/character/RelationshipStatusRow";

/**
 * MainIdentityBlock — who this character is, at a glance.
 *
 * The information is grouped so that related facts sit together: age, birthday and zodiac in one
 * row; where they live in the next; gender, ethnicity and orientation after that; then their
 * relationship standing; then their housing. Every value here is the character's own existing
 * record — nothing is derived from a name or invented to fill a space, and the editable fields
 * keep their existing controls.
 */

function Field({ label, children }) {
  return (
    <div className="min-w-0">
      <p className="text-muted-foreground uppercase tracking-wider mb-1">{label}</p>
      <div className="text-foreground font-medium break-words">{children}</div>
    </div>
  );
}

export default function MainIdentityBlock({ character, currentUser, avatarLookupCharacters = [], ageLabel, zodiacData, zodiacSign }) {
  // A recorded birthday is a calendar date, not an instant: it is shown as the date that was
  // recorded, so no timezone can move it to the day before.
  const recordedBirthday = parseBirthday(character?.birthday);
  const birthdayLabel = recordedBirthday
    ? format(new Date(recordedBirthday.year, recordedBirthday.month - 1, recordedBirthday.day), "MMM d")
    : "Not set";

  return (
    <div className="bg-card border border-border rounded-2xl p-4">
      <div className="flex items-center gap-2 mb-4">
        <User className="w-4 h-4 text-primary" />
        <p className="text-xs text-primary font-semibold uppercase tracking-wider">Main Identity</p>
      </div>

      {/* Age · Birthday · Zodiac */}
      <div className="grid grid-cols-3 gap-3 text-xs">
        <Field label="Age">{ageLabel || "—"}</Field>
        <Field label="Birthday">{birthdayLabel}</Field>
        <Field label="Zodiac">
          {zodiacData ? (
            <span className="flex items-center gap-1.5">
              <span className="text-base leading-none">{zodiacData.emoji}</span>
              <span className="capitalize">{zodiacSign}</span>
            </span>
          ) : "—"}
        </Field>
      </div>

      {/* Gender · Ethnicity · Orientation */}
      <div className="grid grid-cols-3 gap-3 text-xs mt-3">
        <Field label="Gender">{character?.gender || "—"}</Field>
        <Field label="Ethnicity">{(character?.ethnicities || []).join(", ") || "—"}</Field>
        <Field label="Orientation">{character?.sexual_orientation || "—"}</Field>
      </div>

      {/* City · State */}
      <div className="grid grid-cols-2 gap-3 text-xs mt-3">
        <Field label="City">{character?.city || "—"}</Field>
        <Field label="State">{character?.state || "—"}</Field>
      </div>

      {/* Relationship Status, and the people it is about */}
      <div className="mt-3 pt-3 border-t border-border text-xs">
        <RelationshipStatusRow
          character={character}
          currentUser={currentUser}
          avatarLookupCharacters={avatarLookupCharacters}
        />
      </div>

      {/* Housing Status · Home Location */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3 pt-3 border-t border-border text-xs">
        <HousingStatusField character={character} />
        <HomeLocationField character={character} currentUser={currentUser} />
      </div>
    </div>
  );
}