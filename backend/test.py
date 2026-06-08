import cfgrib

GRIB_FILE = r"data/ecmwf/20260606000000-24h-oper-fc.grib2"

datasets = cfgrib.open_datasets(GRIB_FILE)

print("TOTAL DATASETS =", len(datasets))

for i, ds in enumerate(datasets):
    print("\n====================")
    print("DATASET", i)
    print(list(ds.data_vars))