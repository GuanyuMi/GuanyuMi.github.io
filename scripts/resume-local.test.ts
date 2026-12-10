import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeResumeItem, mergeResumeSection } from './resume-local.ts';

const fixture = {
  basics: {
    name: 'Example', image: '', email: '', 'personal-website': '',
    location: { postalCode: '', city: '', countryCode: '', region: '' }, profiles: [],
  },
  education: [], skills: [],
  experience: [{ company: 'Example team', position: 'Developer', startDate: '2026-01', endDate: 'present', description: ['Existing work'] }],
  projects: [{ name: 'Existing project', description: ['Existing content'] }],
};

test('saving one section preserves all other sections', () => {
  const projects = [{ name: 'Updated project', role: 'Developer', startDate: '2026-02', endDate: 'present', description: ['Plain description'] }];
  const saved = mergeResumeSection(fixture, { section: 'projects', value: projects }).data;
  assert.deepEqual(saved.projects, projects);
  for (const section of ['basics', 'education', 'experience', 'skills'] as const) assert.deepEqual(saved[section], fixture[section]);
  assert.equal(fixture.projects[0].name, 'Existing project');
});

test('sequential section saves retain previously saved changes', () => {
  const first = mergeResumeSection(fixture, { section: 'basics', value: { ...fixture.basics, name: 'Saved name' } }).data;
  const second = mergeResumeSection(first, { section: 'projects', value: [] }).data;
  assert.equal(second.basics.name, 'Saved name');
  assert.deepEqual(second.projects, []);
});

test('rejects unknown sections and invalid content', () => {
  assert.throws(() => mergeResumeSection(fixture, null));
  assert.throws(() => mergeResumeSection(fixture, { section: '__proto__', value: {} }));
  assert.throws(() => mergeResumeSection(fixture, { section: 'projects', value: [{ name: 42 }] }));
  assert.throws(() => mergeResumeSection(fixture, { section: 'basics', value: {} }));
});

test('saving one item preserves neighboring entries and sections', () => {
  const current = { ...fixture, projects: [...fixture.projects, { name: 'Neighbor', description: ['Keep this'] }] };
  const saved = mergeResumeItem(current, { section: 'projects', index: 0, length: 2, previous: current.projects[0], value: { ...current.projects[0], name: 'Changed' } }).data;
  assert.equal(saved.projects?.[0].name, 'Changed');
  assert.deepEqual(saved.projects?.[1], current.projects[1]);
  assert.deepEqual(saved.experience, current.experience);
});

test('insertion, reordering and deletion operate on the selected item', () => {
  const inserted = mergeResumeItem(fixture, { section: 'projects', index: null, insertAt: 0, length: 1, value: { name: 'New', description: [] } }).data;
  const moved = mergeResumeItem(inserted, { section: 'projects', operation: 'move', index: 0, length: 2, previous: inserted.projects![0], targetIndex: 1, targetPrevious: inserted.projects![1] }).data;
  assert.deepEqual(moved.projects?.map((item) => item.name), ['Existing project', 'New']);
  const removed = mergeResumeItem(moved, { section: 'projects', operation: 'remove', index: 1, length: 2, previous: moved.projects![1] }).data;
  assert.deepEqual(removed.projects, fixture.projects);
});

test('rejects stale items and changed list structure without overwriting', () => {
  assert.throws(() => mergeResumeItem(fixture, { section: 'projects', index: 0, length: 1, previous: { name: 'Stale' }, value: fixture.projects[0] }));
  assert.throws(() => mergeResumeItem(fixture, { section: 'projects', index: 0, length: 2, previous: fixture.projects[0], value: fixture.projects[0] }));
});

test('education stores college and plain degree as separate fields', () => {
  const value = { institution: 'Example University', college: 'Engineering', location: '', studyType: 'Master', area: 'Computing', startDate: '2024', endDate: '2026', courses: [] };
  const saved = mergeResumeItem(fixture, { section: 'education', index: null, insertAt: 0, length: 0, value }).data;
  assert.deepEqual(saved.education[0], value);
});
