const d = db.getSiblingDB("farmabajio");
const sucursales = ["Aguascalientes","Zacatecas","Jalisco"];
const total = 50000, lote = 5000;
for (let i = 0; i < total; i += lote) {
    const docs = [];
    for (let j = 1; j <= lote; j++) {
        docs.push({
            folio: i + j,
            sucursal: sucursales[Math.floor(Math.random()*3)],
            fecha: new Date(Date.now() - Math.random()*365*24*3600*1000),
            cliente: "C" + Math.floor(Math.random()*5000),
            total: Math.round(Math.random()*150000)/100
        });
    }
    d.ventas.insertMany(docs);
}
print("Total: " + d.ventas.countDocuments());