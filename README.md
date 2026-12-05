# quantgroup.github.io

Quant Group portfolio site for GitHub Pages.

## Run locally

```bash
./jek.sh
```

Then open <http://127.0.0.1:4000>.

## Home page behaviour

The home page is a single-screen spatial circuit interface. The opening Quant Group node shows the full circuit landscape at 1× overview scale. Subsequent nodes use a slightly deeper focused camera: 1.46× on desktop, 1.60× on tablet and 1.84× on compact screens.

Wheel and trackpad gestures advance one node at a time with a protected minimum interval. The camera moves between nodes, then the concept content reveals in sequence from h1 to h2 to paragraph. Arrow keys, swipe and direct node selection remain available. The footer shows the current node number and readiness progress.

Narrative order:

1. Quant Group
2. DNA animation
3. Algorithms
4. Agentic intelligence
5. Scientific data
6. Verifiable intelligence
7. Computational biology
8. Systems at scale

Advancing from the eighth stage returns to the opening overview. Moving backwards from the first stage stays on the overview.

## Structure

- `index.html`: eight-stage portfolio content and circuit node positions
- `_includes/circuit-board.svg`: circuit geometry
- `_includes/site-footer.html`: node count, readiness indicator and footer navigation
- `assets/css/style.css`: shared typography and site shell
- `assets/css/circuit.css`: circuit camera, node atmosphere, cards and footer status
- `assets/js/circuit.js`: node navigation, camera interpolation, reveal timing and trackpad guard
- `assets/js/dna-transition.js`: DNA particle assembly, rendering and measurement overlay
- `contact.html`: contact page
- `legal.html`: legal and privacy page
