const sqlite3 = require('sqlite3').verbose();
const fs = require('fs');
const db = new sqlite3.Database('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/database.sqlite');
const state = JSON.parse(fs.readFileSync('d:/Desktop/year3/Sem3/UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/atom_workbench/public/initial_state.json', 'utf8'));

db.serialize(() => {
    db.run('DELETE FROM habits');
    const stmt = db.prepare('INSERT INTO habits (id, date, habit_name, value) VALUES (?, ?, ?, ?)');
    let idCounter = 1;
    state.habits.forEach(h => {
        if(h.log) {
            for (let date in h.log) {
                if(h.log[date]) {
                    stmt.run(`h-` + (idCounter++), date, h.name, h.log[date]);
                }
            }
        }
    });
    stmt.finalize();
    console.log('Habits seeded successfully.');
});
