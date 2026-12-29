# Local routing encoder

Auto AI Picker uses the [MinishLab potion-base-8M](https://huggingface.co/minishlab/potion-base-8M/tree/bf8b056651a2c21b8d2565580b8569da283cab23) static embedding model. Its model card specifies the MIT license. See LICENSE.txt. The implementation is based on [Model2Vec](https://github.com/MinishLab/model2vec) by Stephan Tulkens and Thomas van Dongen, 2024, DOI 10.5281/zenodo.17270888.

The original weights are distributed here as per-row symmetric int8 values with float32 scales. The original tokenizer vocabulary is stored as an indexed list. Rebuild both assets with scripts/pack-encoder.py. Inputs are pinned by revision and SHA-256. The installed app uses the bundled files directly. No network connection or Python is needed to select a model.
