// What an activation test checked, without the JSON quoting: `loads(anyOf(["a", "b"]))` reads loads(anyOf(a, b)).
export const plainSubject = (subject: string) => subject.replace(/\[|\]|"/g, "");
