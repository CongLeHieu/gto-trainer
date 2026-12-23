| benchmark | value | budget | previous | delta | status |
|---|---|---|---|---|---|
| host.cpu.control | 128 ms | n/a | 123 | +4.2% | — |
| host.loadavg.core | 5.34 load | n/a | 0.770 | +593.5% | — |
| host.alloc.control | 68.93 ms | n/a | 67.39 | +2.3% | — |
| evaluator.7card | 6,418,476 ops/s | ≥ 4,500,000 | 4,530,902 | +41.7% | ok |
| equity.2way.hand-vs-range | 1,488,503 ops/s | ≥ 1,000,000 | 1,716,997 | -13.3% REGRESSION | ok |
| equity.6way.ranges | 275,924 ops/s | ≥ 180,000 | 255,972 | +7.8% | ok |
| pushfold.matrix.load | 4.49 ms | ≤ 12.00 | 4.23 | +6.0% | ok |
| pushfold.matrix.retained | 0.215 MB | ≤ 0.500 | 0.105 | +105.2% REGRESSION | ok |
| pushfold.solve.5bb | 934 ms | ≤ 1,400 | 1,584 | -41.1% | ok |
| pushfold.solve.10bb | 814 ms | ≤ 1,400 | 975 | -16.5% | ok |
| pushfold.solve.20bb | 802 ms | ≤ 1,400 | 1,646 | -51.3% | ok |
| pushfold.solve.40bb | 802 ms | ≤ 1,400 | 1,234 | -35.0% | ok |
| payouts.generate.top20.N10 | 0.004 ms | ≤ 0.050 | 0.004 | +6.9% | ok |
| payouts.generate.top20.N100 | 0.004 ms | ≤ 0.050 | 0.004 | -7.8% | ok |
| payouts.generate.top20.N1000 | 0.027 ms | ≤ 0.200 | 0.029 | -6.4% | ok |
| payouts.generate.top20.N10000 | 0.232 ms | ≤ 1.00 | 0.274 | -15.3% | ok |
| payouts.generate.top20.N100000 | 1.63 ms | ≤ 5.00 | 2.03 | -19.7% | ok |
| settings.json.size.N10000 | 0.350 KB | ≤ 50.00 | 0.350 | 0.0% | ok |
| settings.validate.N10000 | 0.122 ms | ≤ 0.500 | 0.166 | -26.9% | ok |
| settings.serialize.N10000 | 0.003 ms | ≤ 1.00 | 0.003 | -4.3% | ok |
| settings.deserialize.N10000 | 0.093 ms | ≤ 1.00 | 0.095 | -1.8% | ok |
| settings.keystroke.N10000 | 0.110 ms | ≤ 1.00 | 0.039 | +179.3% REGRESSION | ok |
| settings.json.size.N100000 | 0.352 KB | ≤ 500 | 0.352 | 0.0% | ok |
| settings.validate.N100000 | 0.438 ms | ≤ 2.00 | 0.625 | -29.9% | ok |
| settings.serialize.N100000 | 0.002 ms | ≤ 6.00 | 0.002 | +11.5% REGRESSION | ok |
| settings.deserialize.N100000 | 0.432 ms | ≤ 6.00 | 0.647 | -33.3% | ok |
| settings.keystroke.N100000 | 0.428 ms | ≤ 6.00 | 0.446 | -4.0% | ok |
| payouts.parsePaste.10k-lines | 4.37 ms | ≤ 8.00 | 3.98 | +9.9% | ok |
| icm.malmuthHarville.N3 | 0.027 ms | ≤ 0.050 | 0.028 | -2.4% | ok |
| icm.malmuthHarville.N6 | 0.032 ms | ≤ 0.100 | 0.040 | -17.8% | ok |
| icm.malmuthHarville.N9 | 0.203 ms | ≤ 0.500 | 0.258 | -21.2% | ok |
| icm.finalTable.N9.payouts20000 | 1.10 ms | ≤ 2.00 | 1.07 | +2.8% | ok |
| icm.exact.N16 | 2.99 ms | ≤ 15.00 | 3.65 | -17.9% | ok |
| icm.largeField.approx.N1000 | 66.43 ms | ≤ 120 | 69.96 | -5.0% | ok |
| icm.tableField.N9.left1000 | 2.50 ms | ≤ 8.00 | 2.77 | -9.7% | ok |
| icm.tableField.N9.left5000 | 23.01 ms | ≤ 45.00 | 25.69 | -10.4% | ok |
| icm.tableField.N9.left50000 | 34.69 ms | ≤ 80.00 | 34.67 | +0.1% | ok |
| icm.bfMatrix.N9 | 1.80 ms | ≤ 5.00 | 2.38 | -24.4% | ok |
| icm.report.N9.bubble151 | 104 ms | ≤ 300 | 134 | -22.3% | ok |
| icm.report.N9.bubble1501 | 95.85 ms | ≤ 300 | 109 | -12.4% | ok |
| icm.report.N10.matrixBoundary256 | 157 ms | ≤ 300 | 217 | -27.8% | ok |
| icm.report.N8.realistic.bubble101 | 297 ms | ≤ 700 | 322 | -7.8% | ok |
| icm.report.N8.realistic.bubble1501 | 133 ms | ≤ 1,200 | 155 | -13.9% | ok |
| icm.report.N9.left50000 | 192 ms | ≤ 300 | 202 | -5.2% | ok |
| multiway.solve.9max.chipEV | 388 ms | ≤ 3,000 | 452 | -14.2% | ok |
| multiway.solve.9max.chipEV.pko | 1,221 ms | ≤ 3,000 | 1,765 | -30.8% | ok |
| multiway.solve.9max.icm.bubble151 | 1,111 ms | ≤ 8,000 | 1,656 | -32.9% | ok |
| multiway.solve.9max.icm.pko.bubble1501 | 502 ms | ≤ 8,000 | 546 | -8.0% | ok |
| multiway.solve.9max.icm.pko.perSeat.left100k | 2,890 ms | ≤ 8,000 | 3,701 | -21.9% | ok |
| nashChart.build.6max.none | 15,284 ms | ≤ 27,000 | 26,020 | -41.3% | ok |
| nashChart.build.7max.bb | 28,010 ms | ≤ 46,000 | 40,029 | -30.0% | ok |
| nashChart.build.9max.bb | 49,180 ms | ≤ 80,000 | 70,485 | -30.2% | ok |
| study.solve.9max.icm.pko.bubble | 1,588 ms | ≤ 8,000 | 2,245 | -29.3% | ok |
| study.compare.9max.chipEV-icm.pko.bubble | 5,918 ms | ≤ 11,000 | 10,234 | -42.2% | ok |
| study.report.9max.icm.cached | 0.208 ms | ≤ 25.00 | 0.336 | -38.1% | ok |
| study.report.9max.icm.cached.utgOpen | 0.564 ms | ≤ 25.00 | 0.963 | -41.4% | ok |
| drill.generate.9max.icm.pko.bubble | 0.351 ms | ≤ 2.00 | 0.652 | -46.2% | ok |
| drill.table.plan | 0.029 ms | ≤ 2.00 | 0.020 | +43.8% REGRESSION | ok |
| drill.satellite.generate | 0.329 ms | ≤ 2.00 | 0.430 | -23.5% | ok |
| drill.spot.8max.chipEV.early | 1,257 ms | ≤ 3,000 | 1,967 | -36.1% | ok |
| drill.spot.9max.icm.pko.bubble | 4,352 ms | ≤ 8,000 | 5,610 | -22.4% | ok |
| drill.rng.hand | 0.014 ms | ≤ 1.00 | 0.011 | +32.9% REGRESSION | ok |
| drill.spot.9max.icm.pko.bubble.p90 | 7,724 ms | ≤ 8,000 | 9,250 | -16.5% | ok |
| drill.payoffs.pull3.model.max | 1,673 ms | ≤ 2,500 | — | — | ok |
| drill.generate.field.mid | 0.314 ms | ≤ 2.00 | 0.607 | -48.4% | ok |
| drill.report.1000 | 1.19 ms | ≤ 10.00 | 2.14 | -44.3% | ok |
| drill.replay.rebuild10 | 1.05 ms | ≤ 10.00 | 1.13 | -6.4% | ok |
| preflop.solve.8max.25bb.utg | 672 ms | ≤ 4,000 | 923 | -27.3% | ok |
| preflop.solve.9max.60bb.utg | 1,840 ms | ≤ 6,000 | 2,659 | -30.8% | ok |
| preflop.solve.8max.25bb.btn | 213 ms | ≤ 1,000 | 299 | -28.7% | ok |
| preflop.solve.hu.40bb | 120 ms | ≤ 500 | 204 | -41.0% | ok |
| preflop.solve.9max.40bb.utg | 1,321 ms | ≤ 6,000 | 2,156 | -38.7% | ok |
| preflop.solve.hu.50bb | 180 ms | ≤ 500 | 284 | -36.5% | ok |
| preflop.solve.9max.19bb.classic.utg | 1,018 ms | ≤ 6,000 | 1,216 | -16.3% | ok |
| preflop.report.node | 0.247 ms | ≤ 10.00 | 0.379 | -34.8% | ok |
| preflop.equities.8max.utg | 3.55 ms | n/a | 5.88 | -39.6% | — |
| preflop.solve.peakMemory | 19.56 MB | n/a | 18.04 | +8.4% | — |
| preflop.solve.liveMemory | 8.37 MB | ≤ 16.00 | 8.07 | +3.7% | ok |
| preflop.grid.decode.ring.b8 | 22.85 ms | ≤ 30.00 | 28.54 | -20.0% | ok |
| preflop.grid.decode.ring.b8.s60 | 26.65 ms | ≤ 30.00 | 28.62 | -6.9% | ok |
| drill.payoffs.pull3.threads.max | 1,718 ms | ≤ 5,600 | — | — | ok |
| drill.payoffs.subgame.typical | 544 ms | n/a | — | — | — |
| preflop.icm.9max.nearBubble.60bb.utg | 4,223 ms | ≤ 8,000 | — | — | ok |
| preflop.icm.9max.nearBubble.60bb.utg.nextOpener | 1,290 ms | ≤ 2,200 | — | — | ok |
| preflop.icm.9max.nearBubble.60bb.utg.peakMemory | 31.86 MB | n/a | — | — | — |
| preflop.icm.9max.bubble.30bb.utg | 3,454 ms | ≤ 5,500 | — | — | ok |
| preflop.icm.9max.bubble.30bb.btn | 2,062 ms | ≤ 3,600 | — | — | ok |
| preflop.icm.9max.finalTable.30bb.utg | 919 ms | ≤ 1,400 | — | — | ok |
| bundle.Card.js.raw | 0.184 KB | n/a | — | — | — |
| bundle.Card.js.gzip | 0.168 KB | n/a | — | — | — |
| bundle.DrillFeedback.js.raw | 5.27 KB | ≤ 6.05 | 5.30 | -0.6% | ok |
| bundle.DrillFeedback.js.gzip | 2.50 KB | ≤ 2.90 | 2.52 | -0.7% | ok |
| bundle.DrillRun.js.raw | 16.26 KB | ≤ 17.90 | 16.36 | -0.6% | ok |
| bundle.DrillRun.js.gzip | 7.04 KB | ≤ 7.75 | 7.08 | -0.6% | ok |
| bundle.DrillTab.js.raw | 30.13 KB | ≤ 41.60 | 41.46 | -27.3% | ok |
| bundle.DrillTab.js.gzip | 11.19 KB | ≤ 15.70 | 15.68 | -28.6% | ok |
| bundle.DrillTable.js.raw | 3.44 KB | ≤ 3.70 | 3.47 | -1.0% | ok |
| bundle.DrillTable.js.gzip | 1.73 KB | ≤ 1.90 | 1.75 | -1.1% | ok |
| bundle.Glossary.css.raw | 0.662 KB | ≤ 0.800 | 0.662 | 0.0% | ok |
| bundle.Glossary.css.gzip | 0.356 KB | ≤ 0.430 | 0.356 | 0.0% | ok |
| bundle.Glossary.js.raw | 10.24 KB | ≤ 11.60 | 10.24 | 0.0% | ok |
| bundle.Glossary.js.gzip | 4.49 KB | ≤ 5.10 | 4.49 | -0.0% | ok |
| bundle.HandsTab.js.raw | 24.89 KB | n/a | — | — | — |
| bundle.HandsTab.js.gzip | 9.81 KB | n/a | — | — | — |
| bundle.IcmTab.js.raw | 15.90 KB | ≤ 19.00 | 15.90 | 0.0% | ok |
| bundle.IcmTab.js.gzip | 6.02 KB | ≤ 7.50 | 6.02 | +0.0% | ok |
| bundle.LabPage.js.raw | 10.58 KB | ≤ 10.00 | — | — | FAIL |
| bundle.LabPage.js.gzip | 4.42 KB | ≤ 4.30 | — | — | FAIL |
| bundle.LabPage.css.raw | 1.28 KB | ≤ 0.850 | — | — | FAIL |
| bundle.LabPage.css.gzip | 0.590 KB | ≤ 0.500 | — | — | FAIL |
| bundle.NashChart.js.raw | 10.23 KB | ≤ 11.80 | 10.23 | -0.0% | ok |
| bundle.NashChart.js.gzip | 4.49 KB | ≤ 5.20 | 4.48 | +0.1% | ok |
| bundle.NashChart.css.raw | 0.620 KB | ≤ 0.720 | 0.620 | 0.0% | ok |
| bundle.NashChart.css.gzip | 0.390 KB | ≤ 0.450 | 0.390 | 0.0% | ok |
| bundle.PreflopStudy.js.raw | 18.63 KB | ≤ 18.40 | 14.79 | +25.9% REGRESSION | FAIL |
| bundle.PreflopStudy.js.gzip | 7.07 KB | ≤ 7.10 | 5.79 | +22.1% REGRESSION | ok (near budget) |
| bundle.PreflopStudy.css.raw | 2.44 KB | ≤ 2.60 | 1.68 | +45.2% REGRESSION | ok |
| bundle.PreflopStudy.css.gzip | 0.976 KB | ≤ 1.06 | 0.747 | +30.6% REGRESSION | ok |
| bundle.RangeImport.js.raw | 16.04 KB | ≤ 18.30 | 16.04 | -0.0% | ok |
| bundle.RangeImport.js.gzip | 6.21 KB | ≤ 7.30 | 6.21 | +0.0% | ok |
| bundle.SessionReport.js.raw | 10.97 KB | ≤ 12.70 | 10.93 | +0.3% | ok |
| bundle.SessionReport.js.gzip | 4.72 KB | ≤ 5.50 | 4.70 | +0.3% | ok |
| bundle.SolverTab.js.raw | 15.45 KB | ≤ 20.00 | 15.45 | 0.0% | ok |
| bundle.SolverTab.js.gzip | 5.87 KB | ≤ 8.50 | 5.87 | +0.0% | ok |
| bundle.SolverTab.css.raw | 0.185 KB | ≤ 0.220 | 0.185 | 0.0% | ok |
| bundle.SolverTab.css.gzip | 0.158 KB | ≤ 0.190 | 0.158 | 0.0% | ok |
| bundle.StudyTab.js.raw | 25.19 KB | ≤ 28.80 | 25.19 | 0.0% | ok |
| bundle.StudyTab.js.gzip | 8.86 KB | ≤ 10.80 | 8.85 | +0.1% | ok |
| bundle.TournamentSettingsDrawer.js.raw | 11.35 KB | n/a | 11.35 | +0.0% | — |
| bundle.TournamentSettingsDrawer.js.gzip | 3.90 KB | n/a | 3.90 | 0.0% | — |
| bundle.chartWorker.js.raw | 22.59 KB | ≤ 26.20 | 22.56 | +0.2% | ok |
| bundle.chartWorker.js.gzip | 9.79 KB | ≤ 11.40 | 9.78 | +0.1% | ok |
| bundle.chips.js.raw | 2.84 KB | ≤ 3.30 | 2.84 | 0.0% | ok |
| bundle.chips.js.gzip | 1.36 KB | ≤ 1.60 | 1.37 | -0.1% | ok |
| bundle.display.js.raw | 0.281 KB | ≤ 0.350 | 0.281 | 0.0% | ok |
| bundle.display.js.gzip | 0.246 KB | ≤ 0.300 | 0.246 | 0.0% | ok |
| bundle.drill.js.raw | 11.80 KB | n/a | — | — | — |
| bundle.drill.js.gzip | 5.49 KB | n/a | — | — | — |
| bundle.drillField.js.raw | 1.82 KB | ≤ 2.15 | 1.85 | -1.8% | ok |
| bundle.drillField.js.gzip | 1.03 KB | ≤ 1.25 | 1.05 | -1.9% | ok |
| bundle.drillSatellite.js.raw | 2.53 KB | ≤ 2.90 | 2.56 | -1.4% | ok |
| bundle.drillSatellite.js.gzip | 1.35 KB | ≤ 1.60 | 1.37 | -1.8% | ok |
| bundle.drillTable.css.raw | 0.158 KB | ≤ 0.190 | 0.158 | 0.0% | ok |
| bundle.drillTable.css.gzip | 0.134 KB | ≤ 0.160 | 0.134 | 0.0% | ok |
| bundle.drillTable.js.raw | 1.90 KB | ≤ 2.25 | 1.90 | -0.3% | ok |
| bundle.drillTable.js.gzip | 1.05 KB | ≤ 1.30 | 1.05 | 0.0% | ok |
| bundle.drillTableSpot.js.raw | 0.740 KB | ≤ 0.890 | 0.773 | -4.3% | ok |
| bundle.drillTableSpot.js.gzip | 0.455 KB | ≤ 0.540 | 0.475 | -4.1% | ok |
| bundle.drillTimebank.js.raw | 2.38 KB | ≤ 2.85 | 2.39 | -0.2% | ok |
| bundle.drillTimebank.js.gzip | 1.34 KB | ≤ 1.60 | 1.35 | -0.2% | ok |
| bundle.equity-matrix.js.raw | 83.29 KB | ≤ 90.00 | 83.29 | 0.0% | ok |
| bundle.equity-matrix.js.gzip | 37.17 KB | ≤ 40.00 | 37.17 | 0.0% | ok |
| bundle.equity-ties.js.raw | 50.83 KB | ≤ 60.00 | 50.83 | 0.0% | ok |
| bundle.equity-ties.js.gzip | 19.95 KB | ≤ 24.00 | 19.95 | 0.0% | ok |
| bundle.icm.js.raw | 12.18 KB | ≤ 13.00 | 12.18 | 0.0% | ok |
| bundle.icm.js.gzip | 5.54 KB | ≤ 6.00 | 5.54 | 0.0% | ok |
| bundle.icm.2.js.raw | 3.36 KB | ≤ 3.50 | 3.36 | +0.1% | ok |
| bundle.icm.2.js.gzip | 1.67 KB | ≤ 1.80 | 1.67 | -0.1% | ok |
| bundle.icmPool.js.raw | 3.37 KB | ≤ 3.70 | 3.37 | 0.0% | ok |
| bundle.icmPool.js.gzip | 1.81 KB | ≤ 2.00 | 1.81 | +0.1% | ok |
| bundle.icmWorker.js.raw | 9.55 KB | ≤ 10.70 | 9.55 | 0.0% | ok |
| bundle.icmWorker.js.gzip | 4.43 KB | ≤ 4.90 | 4.43 | 0.0% | ok |
| bundle.index.js.raw | 193 KB | ≤ 200 | 193 | +0.4% | ok |
| bundle.index.js.gzip | 64.78 KB | ≤ 65.00 | 64.54 | +0.4% | ok (near budget) |
| bundle.index.css.raw | 42.11 KB | ≤ 13.00 | 40.13 | +4.9% | FAIL |
| bundle.index.css.gzip | 13.51 KB | ≤ 3.80 | 13.05 | +3.5% | FAIL |
| bundle.nash-2-bb-1.js.raw | 0.884 KB | ≤ 1.10 | 0.884 | 0.0% | ok |
| bundle.nash-2-bb-1.js.gzip | 0.536 KB | ≤ 0.700 | 0.536 | 0.0% | ok |
| bundle.nash-2-classic-0.1.js.raw | 0.974 KB | ≤ 1.20 | 0.974 | 0.0% | ok |
| bundle.nash-2-classic-0.1.js.gzip | 0.608 KB | ≤ 0.700 | 0.608 | 0.0% | ok |
| bundle.nash-2-classic-0.125.js.raw | 0.968 KB | ≤ 1.20 | 0.968 | 0.0% | ok |
| bundle.nash-2-classic-0.125.js.gzip | 0.602 KB | ≤ 0.700 | 0.602 | 0.0% | ok |
| bundle.nash-2-none-0.js.raw | 0.937 KB | ≤ 1.10 | 0.937 | 0.0% | ok |
| bundle.nash-2-none-0.js.gzip | 0.601 KB | ≤ 0.700 | 0.601 | 0.0% | ok |
| bundle.nash-6-bb-1.js.raw | 5.86 KB | ≤ 6.80 | 5.86 | 0.0% | ok |
| bundle.nash-6-bb-1.js.gzip | 2.54 KB | ≤ 3.00 | 2.54 | 0.0% | ok |
| bundle.nash-6-classic-0.125.js.raw | 6.04 KB | ≤ 7.00 | 6.04 | 0.0% | ok |
| bundle.nash-6-classic-0.125.js.gzip | 2.66 KB | ≤ 3.10 | 2.66 | 0.0% | ok |
| bundle.nash-6-none-0.js.raw | 6.36 KB | ≤ 7.40 | 6.36 | 0.0% | ok |
| bundle.nash-6-none-0.js.gzip | 2.63 KB | ≤ 3.10 | 2.63 | 0.0% | ok |
| bundle.nash-7-bb-1.js.raw | 7.75 KB | ≤ 9.00 | 7.75 | 0.0% | ok |
| bundle.nash-7-bb-1.js.gzip | 3.12 KB | ≤ 3.60 | 3.12 | 0.0% | ok |
| bundle.nash-7-classic-0.125.js.raw | 7.88 KB | ≤ 9.10 | 7.88 | 0.0% | ok |
| bundle.nash-7-classic-0.125.js.gzip | 3.17 KB | ≤ 3.70 | 3.17 | 0.0% | ok |
| bundle.nash-7-none-0.js.raw | 8.42 KB | ≤ 9.70 | 8.42 | 0.0% | ok |
| bundle.nash-7-none-0.js.gzip | 3.21 KB | ≤ 3.80 | 3.21 | 0.0% | ok |
| bundle.nash-8-bb-1.js.raw | 9.93 KB | ≤ 11.50 | 9.93 | 0.0% | ok |
| bundle.nash-8-bb-1.js.gzip | 3.72 KB | ≤ 4.30 | 3.72 | 0.0% | ok |
| bundle.nash-8-classic-0.125.js.raw | 9.90 KB | ≤ 11.40 | 9.90 | 0.0% | ok |
| bundle.nash-8-classic-0.125.js.gzip | 3.76 KB | ≤ 4.40 | 3.76 | 0.0% | ok |
| bundle.nash-8-none-0.js.raw | 10.68 KB | ≤ 12.30 | 10.68 | 0.0% | ok |
| bundle.nash-8-none-0.js.gzip | 3.75 KB | ≤ 4.40 | 3.75 | 0.0% | ok |
| bundle.nash-9-bb-1.js.raw | 12.27 KB | ≤ 14.20 | 12.27 | 0.0% | ok |
| bundle.nash-9-bb-1.js.gzip | 4.32 KB | ≤ 5.00 | 4.32 | 0.0% | ok |
| bundle.nash-9-classic-0.125.js.raw | 12.31 KB | ≤ 14.20 | 12.31 | 0.0% | ok |
| bundle.nash-9-classic-0.125.js.gzip | 4.42 KB | ≤ 5.10 | 4.42 | 0.0% | ok |
| bundle.nash-9-none-0.js.raw | 13.19 KB | ≤ 15.20 | 13.19 | 0.0% | ok |
| bundle.nash-9-none-0.js.gzip | 4.29 KB | ≤ 5.00 | 4.29 | 0.0% | ok |
| bundle.num.js.raw | 0.198 KB | n/a | 0.198 | 0.0% | — |
| bundle.num.js.gzip | 0.159 KB | n/a | 0.159 | 0.0% | — |
| bundle.phudu-latin-700-normal.woff2.raw | 11.42 KB | n/a | — | — | — |
| bundle.phudu-latin-700-normal.woff2.gzip | 11.42 KB | n/a | — | — | — |
| bundle.phudu-latin-700-normal.woff.raw | 14.55 KB | n/a | — | — | — |
| bundle.phudu-latin-700-normal.woff.gzip | 14.49 KB | n/a | — | — | — |
| bundle.phudu-latin-ext-700-normal.woff.raw | 9.25 KB | n/a | — | — | — |
| bundle.phudu-latin-ext-700-normal.woff.gzip | 9.24 KB | n/a | — | — | — |
| bundle.phudu-latin-ext-700-normal.woff2.raw | 7.14 KB | n/a | — | — | — |
| bundle.phudu-latin-ext-700-normal.woff2.gzip | 7.17 KB | n/a | — | — | — |
| bundle.phudu-vietnamese-700-normal.woff.raw | 4.38 KB | n/a | — | — | — |
| bundle.phudu-vietnamese-700-normal.woff.gzip | 4.34 KB | n/a | — | — | — |
| bundle.pkoRatio.js.raw | 0.767 KB | ≤ 0.900 | 0.767 | 0.0% | ok |
| bundle.pkoRatio.js.gzip | 0.543 KB | ≤ 0.650 | 0.542 | +0.2% | ok |
| bundle.postflopWorker.js.raw | 3.95 KB | ≤ 4.20 | — | — | ok |
| bundle.postflopWorker.js.gzip | 1.96 KB | ≤ 2.10 | — | — | ok |
| bundle.preflopIcm.js.raw | 1.01 KB | n/a | — | — | — |
| bundle.preflopIcm.js.gzip | 0.622 KB | n/a | — | — | — |
| bundle.preflopService.js.raw | 32.34 KB | ≤ 32.10 | 27.52 | +17.5% REGRESSION | FAIL |
| bundle.preflopService.js.gzip | 13.26 KB | ≤ 13.10 | 11.22 | +18.2% REGRESSION | FAIL |
| bundle.preflopStudy.js.raw | 12.70 KB | ≤ 13.20 | 10.57 | +20.2% REGRESSION | ok |
| bundle.preflopStudy.js.gzip | 5.64 KB | ≤ 5.80 | 4.66 | +20.9% REGRESSION | ok (near budget) |
| bundle.pushfoldMulti.js.raw | 13.27 KB | ≤ 14.00 | 12.89 | +2.9% | ok |
| bundle.pushfoldMulti.js.gzip | 5.96 KB | ≤ 6.00 | 5.79 | +3.0% | ok (near budget) |
| bundle.pushfoldMulti.2.js.raw | 5.36 KB | ≤ 6.60 | 5.36 | +0.1% | ok |
| bundle.pushfoldMulti.2.js.gzip | 2.54 KB | ≤ 3.20 | 2.53 | +0.1% | ok |
| bundle.shippedCharts.js.raw | 6.83 KB | ≤ 7.90 | 6.83 | 0.0% | ok |
| bundle.shippedCharts.js.gzip | 2.71 KB | ≤ 3.15 | 2.71 | +0.0% | ok |
| bundle.solver.wasm.raw | 64.42 KB | ≤ 73.60 | — | — | ok |
| bundle.solver.wasm.gzip | 25.38 KB | ≤ 28.90 | — | — | ok |
| bundle.study.js.raw | 8.29 KB | ≤ 9.80 | 8.29 | 0.0% | ok |
| bundle.study.js.gzip | 4.03 KB | ≤ 4.75 | 4.03 | +0.0% | ok |
| bundle.study.2.js.raw | 4.18 KB | ≤ 4.80 | 4.18 | +0.1% | ok |
| bundle.study.2.js.gzip | 2.04 KB | ≤ 2.35 | 2.03 | +0.1% | ok |
| bundle.worker.js.raw | 9.29 KB | ≤ 10.20 | 9.21 | +0.8% | ok |
| bundle.worker.js.gzip | 4.34 KB | ≤ 4.80 | 4.31 | +0.6% | ok |
| bundle.index.js.prod.raw | 200 KB | ≤ 205 | 196 | +2.1% | ok (near budget) |
| bundle.index.js.prod.gzip | 67.00 KB | ≤ 67.00 | 65.57 | +2.2% | FAIL |
| bundle.supabaseClient.js.prod.raw | 227 KB | ≤ 261 | 227 | 0.0% | ok |
| bundle.supabaseClient.js.prod.gzip | 59.16 KB | ≤ 68.00 | 59.16 | 0.0% | ok |
| preflop.grid.prefetch.max.gzip | 61.77 KB | ≤ 70.00 | 61.76 | +0.0% | ok |
| preflop.grid.file.max.gzip | 11.79 KB | ≤ 12.00 | 11.79 | 0.0% | ok (near budget) |
| preflop.grid.total.gzip | 965 KB | ≤ 1,500 | 967 | -0.2% | ok |
| preflop.grid.total.raw | 3,893 KB | ≤ 4,000 | 3,901 | -0.2% | ok (near budget) |
| app.firstLoad.tti | 109 ms | ≤ 300 | 122 | -10.3% | ok |
| app.firstLoad.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.tab.Trainer.tti | 50.80 ms | ≤ 150 | 47.10 | +7.9% | ok |
| app.tab.Trainer.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.tab.Ranges.tti | 45.50 ms | ≤ 150 | 48.80 | -6.8% | ok |
| app.tab.Ranges.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.tab.Equity.tti | 32.40 ms | ≤ 150 | 34.30 | -5.5% | ok |
| app.tab.Equity.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.tab.PushFoldSolver.tti | 24.60 ms | ≤ 150 | 32.90 | -25.2% | ok |
| app.tab.PushFoldSolver.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.tab.ICM.tti | 28.30 ms | ≤ 150 | 38.20 | -25.9% | ok |
| app.tab.ICM.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.worker.startup | 9.70 ms | ≤ 50.00 | 11.30 | -14.2% | ok |
| app.pushfold.coldSolve | 839 ms | ≤ 1,500 | 834 | +0.6% | ok |
| app.pushfoldMulti.coldSolve | 832 ms | ≤ 3,000 | 830 | +0.2% | ok |
| app.pushfoldMulti.icm100k.sliderTbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.pushfoldMulti.icm100k.solve | 326 ms | ≤ 8,000 | 327 | -0.2% | ok |
| app.tab.Study.tti | 34.10 ms | ≤ 150 | 32.80 | +4.0% | ok |
| app.study.firstSolve | 1,331 ms | ≤ 3,000 | 1,332 | -0.1% | ok |
| app.study.firstSolve.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.study.compareIcm | 1,854 ms | ≤ 8,000 | 1,855 | -0.0% | ok |
| app.study.compareIcm.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.study.preflop.first | 241 ms | ≤ 500 | 167 | +44.4% REGRESSION | ok |
| app.study.preflop.first.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.study.preflop.switchHero | 40.90 ms | ≤ 150 | 23.90 | +71.1% REGRESSION | ok |
| app.study.preflop.switchStack | 71.20 ms | ≤ 150 | 72.00 | -1.1% | ok |
| app.study.preflop.offGrid | 342 ms | ≤ 4,000 | 355 | -3.7% | ok |
| app.drill.firstSpot | 841 ms | ≤ 3,000 | 837 | +0.4% | ok |
| app.drill.firstSpot.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.drill.next | 15.10 ms | ≤ 500 | 15.10 | +0.0% | ok |
| app.drill.report.open | 84.50 ms | ≤ 300 | 76.60 | +10.3% REGRESSION | ok |
| app.drill.timer.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.drill.timer.outsideMutations | 0.000 count | ≤ 0.000 | 0.000 | — | ok |
| app.drill.next.icm | 23.40 ms | ≤ 500 | 20.10 | +16.4% REGRESSION | ok |
| app.drill.table.first | 316 ms | ≤ 8,000 | 349 | -9.6% | ok |
| app.drill.table.next | 15.60 ms | ≤ 500 | 15.00 | +4.0% | ok |
| app.drill.satellite.first | 1,206 ms | n/a | 2,373 | -49.2% | — |
| app.drill.satellite.next | 18.20 ms | ≤ 500 | 22.70 | -19.8% | ok |
| host.loadavg.app | 1.16 load | n/a | 0.980 | +18.4% | — |
| app.ranges.import.open | 82.30 ms | ≤ 200 | 79.00 | +4.2% | ok |
| app.ranges.import.preflop | 233 ms | ≤ 500 | 243 | -4.4% | ok |
| app.ranges.import.preflop.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.ranges.import.nash | 62.10 ms | ≤ 300 | 58.50 | +6.2% | ok |
| app.ranges.import.nash.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.nashChart.open | 71.80 ms | ≤ 150 | 72.70 | -1.2% | ok |
| app.nashChart.open.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.nashChart.switch | 48.80 ms | ≤ 150 | 48.10 | +1.5% | ok |
| app.nashChart.switch.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.nashChart.hover.max | 7.30 ms | ≤ 25.00 | 7.90 | -7.6% | ok |
| app.nashChart.hover.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.nashChart.onDemand.6max | 5,380 ms | ≤ 12,000 | 6,397 | -15.9% | ok |
| app.nashChart.onDemand.6max.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.settings.drawerOpen | 44.90 ms | ≤ 150 | 54.20 | -17.2% | ok |
| app.settings.type100k.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.settings.storage100k | 0.418 KB | ≤ 500 | 0.418 | 0.0% | ok |
| app.firstLoad.tti.saved100k | 83.00 ms | ≤ 300 | 86.70 | -4.3% | ok |
| app.icm.result.field100k | 131 ms | ≤ 1,500 | 137 | -4.6% | ok |
| app.icm.result.field100k.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.term.firstOpen | 72.30 ms | ≤ 150 | 80.70 | -10.4% | ok |
| app.term.firstOpen.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.term.open.cached | 13.60 ms | ≤ 50.00 | 12.60 | +7.9% | ok |
| app.glossary.open | 59.90 ms | ≤ 150 | 55.70 | +7.5% | ok |
| app.glossary.open.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.drill.next.icm.1s.p90 | 39.00 ms | ≤ 500 | 23.90 | +63.2% REGRESSION | ok |
| app.drill.next.icm.1s.max | 55.00 ms | ≤ 2,000 | 30.20 | +82.1% REGRESSION | ok |
| app.drill.next.field.1s.p90 | 15.90 ms | ≤ 500 | 25.40 | -37.4% | ok |
| app.drill.next.mid.1s.p90 | 25.40 ms | ≤ 500 | 24.80 | +2.4% | ok |
| app.drill.satellite.next.1s.p90 | 17.10 ms | ≤ 500 | 20.40 | -16.2% | ok |
| app.drill.satellite.next.1s.max | 72.80 ms | n/a | — | — | — |
| app.drill.firstSpot.bubble | 745 ms | ≤ 3,000 | 2,264 | -67.1% | ok |
| app.drill.firstSpot.bubble.p90 | 1,449 ms | n/a | — | — | — |
| app.drill.redeal.cancel | 736 ms | ≤ 3,000 | — | — | ok |
| app.worker.constructs.redeal | 0.000 count | ≤ 0.000 | — | — | ok |
| app.drill.table.rotate.r1.p90 | 23.10 ms | n/a | — | — | — |
| app.drill.table.rotate.r2.p90 | 22.00 ms | n/a | — | — | — |
| app.drill.table.rotate.p90 | 18.70 ms | ≤ 500 | — | — | ok |
| app.drill.table.rotate.redeal | 46.10 ms | ≤ 500 | — | — | ok |
| postflop.river.labDefault | 21.83 ms | ≤ 70.00 | — | — | ok |
| postflop.river.labDefault.wasmMemory | 1.25 MB | n/a | — | — | — |
| postflop.river.narrow.s1.r0 | 11.35 ms | n/a | — | — | — |
| postflop.river.narrow.s1.r0.wasmMemory | 1.19 MB | n/a | — | — | — |
| postflop.river.narrow.s1.r1 | 16.39 ms | n/a | — | — | — |
| postflop.river.narrow.s1.r1.wasmMemory | 1.25 MB | n/a | — | — | — |
| postflop.river.narrow.s1.r2 | 20.58 ms | n/a | — | — | — |
| postflop.river.narrow.s1.r2.wasmMemory | 1.25 MB | n/a | — | — | — |
| postflop.river.narrow.s1.r3 | 20.73 ms | n/a | — | — | — |
| postflop.river.narrow.s1.r3.wasmMemory | 1.25 MB | n/a | — | — | — |
| postflop.river.narrow.s2.r0 | 9.78 ms | n/a | — | — | — |
| postflop.river.narrow.s2.r0.wasmMemory | 1.25 MB | n/a | — | — | — |
| postflop.river.narrow.s2.r1 | 28.39 ms | n/a | — | — | — |
| postflop.river.narrow.s2.r1.wasmMemory | 1.38 MB | n/a | — | — | — |
| postflop.river.narrow.s2.r2 | 42.22 ms | n/a | — | — | — |
| postflop.river.narrow.s2.r2.wasmMemory | 1.38 MB | n/a | — | — | — |
| postflop.river.narrow.s2.r3 | 39.00 ms | n/a | — | — | — |
| postflop.river.narrow.s2.r3.wasmMemory | 1.38 MB | n/a | — | — | — |
| postflop.river.narrow.s3.r0 | 14.07 ms | n/a | — | — | — |
| postflop.river.narrow.s3.r0.wasmMemory | 1.25 MB | n/a | — | — | — |
| postflop.river.narrow.s3.r1 | 38.54 ms | n/a | — | — | — |
| postflop.river.narrow.s3.r1.wasmMemory | 1.38 MB | n/a | — | — | — |
| postflop.river.narrow.s3.r2 | 53.87 ms | n/a | — | — | — |
| postflop.river.narrow.s3.r2.wasmMemory | 1.50 MB | n/a | — | — | — |
| postflop.river.narrow.s3.r3 | 54.22 ms | ≤ 140 | — | — | ok |
| postflop.river.narrow.s3.r3.wasmMemory | 1.50 MB | n/a | — | — | — |
| postflop.river.wide.s1.r0 | 26.59 ms | n/a | — | — | — |
| postflop.river.wide.s1.r0.wasmMemory | 1.56 MB | n/a | — | — | — |
| postflop.river.wide.s1.r1 | 57.83 ms | n/a | — | — | — |
| postflop.river.wide.s1.r1.wasmMemory | 2.00 MB | n/a | — | — | — |
| postflop.river.wide.s1.r2 | 83.21 ms | n/a | — | — | — |
| postflop.river.wide.s1.r2.wasmMemory | 1.88 MB | n/a | — | — | — |
| postflop.river.wide.s1.r3 | 82.20 ms | n/a | — | — | — |
| postflop.river.wide.s1.r3.wasmMemory | 1.88 MB | n/a | — | — | — |
| postflop.river.wide.s2.r0 | 38.19 ms | n/a | — | — | — |
| postflop.river.wide.s2.r0.wasmMemory | 1.63 MB | n/a | — | — | — |
| postflop.river.wide.s2.r1 | 114 ms | n/a | — | — | — |
| postflop.river.wide.s2.r1.wasmMemory | 2.00 MB | n/a | — | — | — |
| postflop.river.wide.s2.r2 | 179 ms | ≤ 430 | — | — | ok |
| postflop.river.wide.s2.r2.wasmMemory | 2.63 MB | n/a | — | — | — |
| postflop.river.wide.s2.r3 | 262 ms | n/a | — | — | — |
| postflop.river.wide.s2.r3.wasmMemory | 2.63 MB | n/a | — | — | — |
| postflop.river.wide.s3.r0 | 53.01 ms | n/a | — | — | — |
| postflop.river.wide.s3.r0.wasmMemory | 2.00 MB | n/a | — | — | — |
| postflop.river.wide.s3.r1 | 169 ms | n/a | — | — | — |
| postflop.river.wide.s3.r1.wasmMemory | 2.81 MB | n/a | — | — | — |
| postflop.river.wide.s3.r2 | 234 ms | n/a | — | — | — |
| postflop.river.wide.s3.r2.wasmMemory | 2.63 MB | n/a | — | — | — |
| postflop.river.wide.s3.r3 | 305 ms | ≤ 390 | — | — | ok |
| postflop.river.wide.s3.r3.wasmMemory | 2.63 MB | n/a | — | — | — |
| postflop.river.wide.s3.r3.spr10 | 616 ms | ≤ 650 | — | — | ok |
| postflop.river.wide.s3.r3.spr10.wasmMemory | 3.00 MB | ≤ 3.50 | — | — | ok |

WARNING near budget (> 97%): bundle.PreflopStudy.js.gzip (99.5% of 7.10), bundle.index.js.gzip (99.7% of 65.00), bundle.preflopStudy.js.gzip (97.2% of 5.80), bundle.pushfoldMulti.js.gzip (99.3% of 6.00), bundle.index.js.prod.raw (97.7% of 205), preflop.grid.file.max.gzip (98.2% of 12.00), preflop.grid.total.raw (97.3% of 4,000)

host: worst control slowdown vs previous +4.2%; host.loadavg.core 5.34, host.loadavg.app 1.16

previous: /home/user/gto-trainer/qa/reports/B-44a/bench-results.json; 10 budget failure(s)
