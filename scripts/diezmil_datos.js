const d = db.getSiblingDB("farmabajio");
const pacientes = Array.from({length: 500}, () => new ObjectId());
const medicos = Array.from({length: 50}, () => new ObjectId());
const sucursales = Array.from({length: 3}, () => new ObjectId());
const meds = ["Naproxeno","Paracetamol","Ibuprofeno","Loratadina","Omeprazol"];
const dosis = ["250 mg","500 mg","750 mg","10 mg"];
const rnd = a => a[Math.floor(Math.random()*a.length)];

const docs = [];
for (let i = 0; i < 10000; i++) {
  docs.push({
    paciente_id: rnd(pacientes), medico_id: rnd(medicos), sucursal_id: rnd(sucursales),
    fecha: new Date(Date.now() - Math.random()*365*24*3600*1000),
    medicamentos: Array.from({length: 1+Math.floor(Math.random()*3)}, () => ({nombre: rnd(meds), dosis: rnd(dosis)}))
  });
}
d.recetas.insertMany(docs);
print("Total: " + d.recetas.countDocuments());