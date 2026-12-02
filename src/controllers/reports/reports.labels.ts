export const dishLabel = (dish: {
  name: string;
  presentation?: string | null;
}) => {
  const presentation = (dish.presentation || "").trim();
  return presentation ? `${dish.name} — ${presentation}` : dish.name;
};
