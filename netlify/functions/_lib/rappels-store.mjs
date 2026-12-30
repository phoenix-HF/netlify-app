import { getStore } from "@netlify/blobs";

// Dernier rappel d'actualiser Battle.net envoyé à chacun, rangé sous son ID Discord : { updatedAt, palier }.
// updatedAt est celui des données au moment du rappel : dès qu'elles sont actualisées, les rappels repartent de zéro.
const store = () => getStore({ name: "battlenet-rappels", consistency: "strong" });

export const getRappel = (id) => store().get(id, { type: "json" });
export const saveRappel = (id, rappel) => store().setJSON(id, rappel);

// Efface les rappels de ceux qui n'ont plus de compte Battle.net relié.
export async function purgeRappels(relies) {
  const { blobs } = await store().list();
  await Promise.all(blobs.filter(({ key }) => !relies.has(key)).map(({ key }) => store().delete(key)));
}
