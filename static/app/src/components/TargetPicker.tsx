import { AsyncSelect } from "@atlaskit/select";
import type { Actor, ConfluenceTarget, JiraTarget } from "../../../../src/core/types";
import { copy } from "../content/copy";
import { call } from "../lib/bridge";
import { Field } from "./ui";

interface Choice<T> { label: string; value: T }

export function ProjectPicker({ value, onChange }: { value: JiraTarget | null; onChange: (value: JiraTarget | null) => void }) {
  const label = (target: JiraTarget) => `${target.projectName} (${target.projectKey})`;
  return (
    <Field label={copy.settings.project} hint={value ? copy.settings.subtask(value.subtaskTypeId !== null) : undefined}>
      {(id) => (
        <AsyncSelect<Choice<JiraTarget>>
          inputId={id} isClearable cacheOptions defaultOptions placeholder="" value={value ? { label: label(value), value } : null}
          loadOptions={async (query) => (await call("findProjects", { query })).projects.map((target) => ({ label: label(target), value: target }))}
          onChange={(choice) => onChange(choice?.value ?? null)}
        />
      )}
    </Field>
  );
}

export function SpacePicker({ value, onChange }: { value: ConfluenceTarget | null; onChange: (value: ConfluenceTarget | null) => void }) {
  const label = (target: ConfluenceTarget) => `${target.spaceName} (${target.spaceKey})`;
  return (
    <Field label={copy.settings.space}>
      {(id) => (
        <AsyncSelect<Choice<ConfluenceTarget>>
          inputId={id} isClearable cacheOptions defaultOptions placeholder="" value={value ? { label: label(value), value } : null}
          loadOptions={async (query) => (await call("findSpaces", { query })).spaces.map((target) => ({ label: label(target), value: target }))}
          onChange={(choice) => onChange(choice?.value ?? null)}
        />
      )}
    </Field>
  );
}

export function PagePicker({ space, onChange }: { space: ConfluenceTarget; onChange: (value: ConfluenceTarget) => void }) {
  return (
    <Field label={copy.settings.page}>
      {(id) => (
        <AsyncSelect<Choice<string>>
          key={space.spaceId} inputId={id} isClearable cacheOptions defaultOptions placeholder=""
          value={space.parentPageId ? { label: space.parentPageTitle ?? space.spaceName, value: space.parentPageId } : null}
          loadOptions={async (query) => (await call("findPages", { spaceId: space.spaceId, query })).pages.map((page) => ({ label: page.title, value: page.id }))}
          onChange={(choice) => onChange({ ...space, parentPageId: choice?.value ?? null, parentPageTitle: choice?.label ?? null })}
        />
      )}
    </Field>
  );
}

const personChoice = (person: Actor): Choice<Actor> => ({ label: person.name, value: person });
const findPeople = async (query: string): Promise<Choice<Actor>[]> =>
  (query.trim() === "" ? [] : (await call("findPeople", { query })).people.map(personChoice));

export function PersonPicker({ label, value, suggestions, onChange }: { label: string; value: Actor | null; suggestions: Actor[]; onChange: (value: Actor | null) => void }) {
  return (
    <AsyncSelect<Choice<Actor>>
      aria-label={label} isClearable cacheOptions defaultOptions={suggestions.map(personChoice)} placeholder={copy.routing.people}
      value={value ? personChoice(value) : null} loadOptions={findPeople} onChange={(choice) => onChange(choice?.value ?? null)}
    />
  );
}

export function PeoplePicker({ label, value, suggestions, onChange }: { label: string; value: Actor[]; suggestions: Actor[]; onChange: (value: Actor[]) => void }) {
  return (
    <AsyncSelect<Choice<Actor>, true>
      aria-label={label} isMulti cacheOptions defaultOptions={suggestions.map(personChoice)} placeholder={copy.routing.people}
      value={value.map(personChoice)} loadOptions={findPeople} onChange={(choices) => onChange(choices.map((choice) => choice.value))}
    />
  );
}
