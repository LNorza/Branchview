//! Asignación de carriles del grafo: algoritmo puro, sin git, fácil de probar.
//! Los índices de carril son estables: un carril conserva su columna hasta que termina.
use crate::domain::Seg;

const PALETTE: u8 = 8;

/// Fila ya calculada (sin metadatos de commit).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LaneRow {
    pub col: u16,
    pub color: u8,
    pub up: Vec<Seg>,
    pub down: Vec<Seg>,
    pub pass: Vec<Seg>,
}

#[derive(Default)]
pub struct LaneLayout<K: Clone + PartialEq> {
    /// Qué commit espera cada carril (el siguiente que debe aparecer) y su color.
    lanes: Vec<Option<(K, u8)>>,
    next_color: u8,
}

impl<K: Clone + PartialEq> LaneLayout<K> {
    pub fn new() -> Self {
        Self { lanes: Vec::new(), next_color: 0 }
    }

    /// Número de carriles ocupados ahora mismo.
    pub fn width(&self) -> u16 {
        self.lanes.len() as u16
    }

    fn alloc(&mut self, key: K, color: Option<u8>) -> usize {
        let color = color.unwrap_or_else(|| {
            let c = self.next_color;
            self.next_color = (self.next_color + 1) % PALETTE;
            c
        });
        if let Some(i) = self.lanes.iter().position(Option::is_none) {
            self.lanes[i] = Some((key, color));
            i
        } else {
            self.lanes.push(Some((key, color)));
            self.lanes.len() - 1
        }
    }

    /// Procesa el siguiente commit (en orden topológico) con sus padres.
    pub fn push(&mut self, id: &K, parents: &[K]) -> LaneRow {
        // Carriles que esperaban este commit; el primero es su columna.
        let waiting: Vec<usize> = self
            .lanes
            .iter()
            .enumerate()
            .filter_map(|(i, l)| l.as_ref().filter(|(k, _)| k == id).map(|_| i))
            .collect();

        let (col, color) = match waiting.first() {
            Some(&i) => (i, self.lanes[i].as_ref().map(|l| l.1).unwrap_or(0)),
            None => {
                let i = self.alloc(id.clone(), None);
                (i, self.lanes[i].as_ref().map(|l| l.1).unwrap_or(0))
            }
        };

        let up: Vec<Seg> = waiting
            .iter()
            .map(|&i| Seg { lane: i as u16, color: self.lanes[i].as_ref().map(|l| l.1).unwrap_or(0) })
            .collect();

        let pass: Vec<Seg> = self
            .lanes
            .iter()
            .enumerate()
            .filter(|(i, l)| l.is_some() && !waiting.contains(i) && *i != col)
            .map(|(i, l)| Seg { lane: i as u16, color: l.as_ref().map(|l| l.1).unwrap_or(0) })
            .collect();

        // Libera los carriles que terminan aquí.
        for &i in &waiting {
            self.lanes[i] = None;
        }
        // La columna del nodo queda libre: la ocupa de nuevo su primer padre (una raíz la deja libre).
        self.lanes[col] = None;

        let mut down = Vec::new();
        for (n, p) in parents.iter().enumerate() {
            // Un padre que ya espera en otro carril: se une a él.
            if let Some(i) = self.lanes.iter().position(|l| l.as_ref().is_some_and(|(k, _)| k == p)) {
                down.push(Seg { lane: i as u16, color: self.lanes[i].as_ref().map(|l| l.1).unwrap_or(0) });
            } else if n == 0 {
                // El primer padre continúa en la misma columna y color.
                self.lanes[col] = Some((p.clone(), color));
                down.push(Seg { lane: col as u16, color });
            } else {
                let i = self.alloc(p.clone(), None);
                down.push(Seg { lane: i as u16, color: self.lanes[i].as_ref().map(|l| l.1).unwrap_or(0) });
            }
        }
        while matches!(self.lanes.last(), Some(None)) {
            self.lanes.pop();
        }
        LaneRow { col: col as u16, color, up, down, pass }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(commits: &[(&'static str, &[&'static str])]) -> (Vec<LaneRow>, u16) {
        let mut l = LaneLayout::new();
        let mut max = 0;
        let rows = commits
            .iter()
            .map(|(id, ps)| {
                let r = l.push(id, ps);
                max = max.max(l.width()).max(r.col + 1);
                r
            })
            .collect();
        (rows, max)
    }

    #[test]
    fn historial_lineal_usa_un_solo_carril() {
        let (rows, max) = run(&[("c", &["b"]), ("b", &["a"]), ("a", &[])]);
        assert_eq!(max, 1);
        assert!(rows.iter().all(|r| r.col == 0));
        assert!(rows[0].up.is_empty()); // el primero no llega de arriba
        assert_eq!(rows[1].up.len(), 1);
        assert!(rows[2].down.is_empty()); // la raíz no sigue
    }

    #[test]
    fn merge_abre_un_segundo_carril_y_se_cierra() {
        // m (padres a, b) → a → b → base
        let (rows, max) = run(&[("m", &["a", "b"]), ("a", &["base"]), ("b", &["base"]), ("base", &[])]);
        assert_eq!(max, 2);
        assert_eq!(rows[0].down.len(), 2);
        assert_eq!(rows[1].col, 0);
        assert_eq!(rows[2].col, 1);
        // «b» se une al carril de «base» en su propia fila; «base» solo recibe uno desde arriba
        assert_eq!(rows[2].down[0].lane, 0);
        assert_eq!(rows[3].up.len(), 1);
    }

    #[test]
    fn el_color_se_mantiene_en_el_mismo_carril() {
        let (rows, _) = run(&[("c", &["b"]), ("b", &["a"]), ("a", &[])]);
        assert_eq!(rows[0].color, rows[2].color);
    }

    #[test]
    fn carril_que_pasa_de_largo_se_marca_como_pass() {
        // x vive en carril 1 mientras se procesan a y b
        let (rows, _) = run(&[("m", &["a", "x"]), ("a", &["b"]), ("b", &["x"]), ("x", &[])]);
        assert_eq!(rows[1].pass.len(), 1);
        assert_eq!(rows[1].pass[0].lane, 1);
    }
}
