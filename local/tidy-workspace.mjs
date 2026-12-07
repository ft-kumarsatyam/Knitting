// Removes sidebar entries a job search does not use. Records and data are not touched.
const url = `${process.env.TWENTY_API_URL}/metadata`;
const gql = async (query, variables) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.TWENTY_API_KEY}` },
    body: JSON.stringify({ query, variables }),
  });
  const { data, errors } = await response.json();
  if (errors) throw new Error(errors[0].message);
  return data;
};

const { navigationMenuItems } = await gql(
  '{ navigationMenuItems { id type name folderId targetObjectMetadataId applicationId } }',
);
const { objects } = await gql('{ objects(paging: { first: 200 }) { edges { node { id namePlural } } } }');
const unused = new Set(
  objects.edges
    .map(({ node }) => node)
    .filter(({ namePlural }) => ['opportunities', 'tasks', 'notes', 'dashboards'].includes(namePlural))
    .map(({ id }) => id),
);
const folders = new Set(
  navigationMenuItems
    .filter((item) => item.type === 'FOLDER' && ['Automations', 'Campaigns'].includes(item.name))
    .map((item) => item.id),
);
const remove = [
  ...navigationMenuItems.filter((item) => folders.has(item.folderId)),
  ...navigationMenuItems.filter((item) => folders.has(item.id) || unused.has(item.targetObjectMetadataId)),
];

for (const { id } of remove) {
  await gql('mutation($id: UUID!) { deleteNavigationMenuItem(id: $id) { id } }', { id });
}
console.log(`Sidebar tidied: ${remove.length} entries removed.`);
