# rig-zombies

Gives the three zombie models that arrived without animation (halloween, troll, mad) a skeleton, skin weights and the
two clips the game uses (**Walk**, **Attack**), and writes game-ready `.glb` files into
`public/models/zombie-arena/zombies/`. The untouched originals are in `originals/`.

```bash
pip install numpy               # matplotlib too, only for --preview
python rig_zombies.py --verify  # regenerate, then re-read every file and check it independently
python rig_zombies.py --preview # also writes pictures of the posed models to ./preview
```

* Joint positions (shoulders, knees, …) are in `MODELS[...]["spec"]` as fractions of the model's height. If a limb drags
  the wrong part of the body, adjust that model's numbers and run the script again.
* The clips are procedural: see `pose()`. Change an angle there to make the walk bigger/smaller.
* `lean` / `head` scale the forward hunch (the "mad" model is already hunched).
* The game does not need Python: the generated `.glb` files are committed. This folder is only for regenerating them.
