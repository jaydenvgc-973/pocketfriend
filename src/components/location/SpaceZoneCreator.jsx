import React, { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * SpaceZoneCreator — adds a room / area to the space being edited.
 *
 * Used inside a Communal / Public Space, so a park, a beach or a courtyard gets its own
 * rooms (Playground, Gazebo, Pier) without leaving the space to edit the property's zone
 * list elsewhere. The room is added to the place's existing zones and assigned to this
 * space at the same time, so it belongs to this space and nothing else.
 */
export default function SpaceZoneCreator({ onAdd, placeholder = "Add a room / area (e.g. Playground, Gazebo)" }) {
  const [value, setValue] = useState("");

  const submit = () => {
    const clean = value.trim();
    if (!clean) return;
    onAdd(clean);
    setValue("");
  };

  return (
    <div className="flex gap-1.5">
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={placeholder}
        className="h-8 rounded-lg text-xs"
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={submit}
        disabled={!value.trim()}
        className="h-8 px-2.5 rounded-lg flex-shrink-0"
      >
        <Plus className="w-3.5 h-3.5" />
      </Button>
    </div>
  );
}