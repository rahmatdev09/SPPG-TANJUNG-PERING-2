const RECIPE_DATA_URL = "https://raw.githubusercontent.com/terarush/api-resepMakananIndonesia/main/data/indonesian_food_recipes.json";
const form = document.getElementById("menuReferenceSearchForm");
const searchInput = document.getElementById("menuReferenceSearch");
const searchButton = document.getElementById("menuReferenceSearchButton");
const statusMessage = document.getElementById("menuReferenceStatus");
const results = document.getElementById("menuReferenceResults");
const pagination = document.getElementById("menuReferencePagination");
const pageInfo = document.getElementById("menuReferencePageInfo");
const pageNumber = document.getElementById("menuReferencePageNumber");
const pageSizeSelect = document.getElementById("menuReferencePageSize");
const prevPageButton = document.getElementById("menuReferencePrevPage");
const nextPageButton = document.getElementById("menuReferenceNextPage");
const recipeModal = document.getElementById("menuRecipeModal");
const recipeModalTitle = document.getElementById("menuRecipeModalTitle");
const recipeModalContent = document.getElementById("menuRecipeModalContent");

if (form && searchInput && searchButton && statusMessage && results) {
  let activeController = null;
  let allRecipesCache = null;
  let currentRecipes = [];
  let currentPage = 1;
  let pageSize = Number(pageSizeSelect?.value) || 12;

  function renderRecipePage() {
    const total = currentRecipes.length;
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    currentPage = Math.min(Math.max(1, currentPage), pageCount);
    const start = (currentPage - 1) * pageSize;
    results.replaceChildren();
    currentRecipes.slice(start, start + pageSize).forEach((recipe) => {
      results.append(createRecipeCard(recipe));
    });
    if (pageInfo) pageInfo.textContent = total
      ? `Menampilkan ${start + 1}–${Math.min(start + pageSize, total)} dari ${total} menu`
      : "Belum ada menu untuk ditampilkan";
    if (pageNumber) pageNumber.textContent = `${currentPage} / ${pageCount}`;
    if (prevPageButton) prevPageButton.disabled = currentPage <= 1 || !total;
    if (nextPageButton) nextPageButton.disabled = currentPage >= pageCount || !total;
    pagination?.classList.toggle("hidden", !total);
  }

  function makeElement(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function safeHttpsUrl(value) {
    try {
      const url = new URL(String(value || ""));
      return url.protocol === "https:" ? url.href : "";
    } catch {
      return "";
    }
  }

  function getIngredients(recipe) {
    const sourceIngredients = recipe.ingredients ?? recipe.Ingredients ?? recipe.ingredient ?? recipe.bahan ?? recipe.bahan_bahan ?? recipe.komposisi ?? [];
    const normalizeIngredient = (item) => {
      if (typeof item === "string") return item.trim();
      const name = String(item?.name || item?.ingredient || item?.bahan || item?.nama_bahan || "").trim();
      const quantity = String(item?.quantity || item?.measure || item?.jumlah || item?.takaran || item?.ukuran || "").trim();
      return [quantity, name].filter(Boolean).join(" ");
    };
    if (Array.isArray(sourceIngredients))
      return sourceIngredients.flatMap((item) => {
        const value = normalizeIngredient(item);
        return value.split(/\s*--\s*|\s*\n+\s*|\s*[,;]\s*(?=(?:\d+(?:[.,/]\d+)?\s*(?:kg|gr|g|ml|l|sdm|sdt|butir|buah|siung|batang|lembar|ikat|ekor|bungkus|sachet|liter|gelas)\b))/i).map((part) => part.trim()).filter(Boolean);
      });
    return typeof sourceIngredients === "string"
      ? sourceIngredients.split(/\s*--\s*|\r?\n+|\s*;\s*/).map((item) => item.trim()).filter(Boolean)
      : [];
  }

  function closeRecipeModal() {
    recipeModal?.classList.add("hidden");
    recipeModal?.classList.remove("flex");
  }

  function showRecipeDetails(recipe) {
    if (!recipeModal || !recipeModalTitle || !recipeModalContent) return;
    recipeModalTitle.textContent = String(recipe.title || "Detail menu");
    recipeModalContent.replaceChildren();

    const imageUrl = safeHttpsUrl(recipe.thumbnail);
    if (imageUrl) {
      const image = makeElement(
        "img",
        "mb-5 max-h-72 w-full rounded-2xl object-cover",
      );
      image.src = imageUrl;
      image.alt = String(recipe.title || "Foto menu");
      image.loading = "lazy";
      recipeModalContent.append(image);
    }

    const meta = [recipe.category, recipe.cookingTime ? `${recipe.cookingTime} menit` : "", recipe.servings ? `${recipe.servings} porsi` : ""]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .join(" · ");
    if (meta)
      recipeModalContent.append(
        makeElement("p", "mb-5 text-sm font-medium text-slate-500", meta),
      );

    const ingredientHeading = makeElement(
      "h3",
      "mb-3 text-base font-bold text-slate-800",
      "Bahan-bahan",
    );
    const ingredientList = makeElement(
      "ul",
      "mb-7 grid grid-cols-1 gap-2 sm:grid-cols-2",
    );
    const ingredients = getIngredients(recipe);
    if (ingredients.length) {
      ingredients.forEach((ingredient) => {
        const item = makeElement(
          "li",
          "flex min-w-0 items-start gap-2.5 rounded-xl border border-slate-100 bg-white px-3 py-2.5 text-sm leading-5 text-slate-700 shadow-sm",
        );
        item.append(
          makeElement("i", "fa-solid fa-check mt-1 text-[11px] text-emerald-600"),
          makeElement("span", "min-w-0 break-words", ingredient),
        );
        ingredientList.append(item);
      });
    } else {
      ingredientList.append(
        makeElement(
          "li",
          "text-sm text-slate-500",
          "Bahan belum dicantumkan oleh sumber.",
        ),
      );
    }
    recipeModalContent.append(ingredientHeading, ingredientList);

    recipeModalContent.append(
      makeElement(
        "h3",
        "mb-3 text-base font-bold text-slate-800",
        "Cara memasak",
      ),
    );
    const sourceSteps = recipe.steps ?? recipe.Steps ?? recipe.instruction ?? recipe.instructions ?? recipe.langkah ?? recipe.cara ?? recipe.cara_memasak ?? recipe.procedure ?? [];
    const instructions = Array.isArray(sourceSteps)
      ? sourceSteps.map((step) => String(step?.instruction || step?.intruction || step?.description || step?.step || step || "").trim()).filter(Boolean)
      : String(sourceSteps || "").split(/\r?\n+/).map((step) => step.trim()).filter(Boolean);
    const instructionList = makeElement(
      "ol",
      "mb-6 list-decimal space-y-3 pl-5 text-sm leading-6 text-slate-700",
    );
    if (instructions.length) {
      instructions.forEach((step) =>
        instructionList.append(makeElement("li", "", step)),
      );
    } else {
      instructionList.append(
        makeElement(
          "li",
          "",
          "Cara penyajian belum dicantumkan oleh sumber.",
        ),
      );
    }
    recipeModalContent.append(instructionList);

    const recipeSource = safeHttpsUrl(recipe.URL ?? recipe.url ?? recipe.source);
    if (recipeSource) {
      const sourceLink = makeElement("a", "inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50", "Buka sumber resep");
      sourceLink.href = recipeSource;
      sourceLink.target = "_blank";
      sourceLink.rel = "noopener noreferrer";
      recipeModalContent.append(sourceLink);
    }
    recipeModalContent.append(makeElement("p", "mt-3 text-xs text-slate-400", "Sumber data: dataset resep masakan Indonesia."));

    recipeModal.classList.remove("hidden");
    recipeModal.classList.add("flex");
  }

  function createRecipeCard(recipe) {
    const card = makeElement(
      "article",
      "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-lg",
    );
    const imageUrl = safeHttpsUrl(recipe.thumbnail);
    if (imageUrl) {
      const image = makeElement("img", "h-48 w-full object-cover");
      image.src = imageUrl;
      image.alt = String(recipe.title || "Foto menu");
      image.loading = "lazy";
      card.append(image);
    }

    const body = makeElement("div", "p-5");
    const category = [recipe.category, recipe.cookingTime ? `${recipe.cookingTime} menit` : ""]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .join(" · ");
    if (category)
      body.append(
        makeElement(
          "p",
          "mb-2 text-[11px] font-bold uppercase tracking-wide text-sky-700",
          category,
        ),
      );
    body.append(
      makeElement(
        "h2",
        "text-lg font-bold leading-snug text-slate-800",
        String(recipe.title || "Nama menu tidak tersedia"),
      ),
    );
    const ingredients = getIngredients(recipe);
    body.append(
      makeElement(
        "p",
        "mt-2 text-sm text-slate-500",
        `${ingredients.length} bahan tercantum${recipe.servings ? ` · ${recipe.servings} porsi` : ""}`,
      ),
    );
    const detailsButton = makeElement(
      "button",
      "mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-700",
      "Lihat bahan dan cara memasak",
    );
    detailsButton.type = "button";
    detailsButton.addEventListener("click", () => showRecipeDetails(recipe));
    body.append(detailsButton);
    card.append(body);
    return card;
  }

  async function searchRecipes(query) {
    const searchTerm = String(query || "").trim();

    activeController?.abort();
    const requestController = new AbortController();
    activeController = requestController;
    results.replaceChildren();
    statusMessage.textContent = searchTerm ? "Sedang mencari referensi menu..." : "Memuat semua referensi menu...";
    searchButton.disabled = true;
      searchButton.querySelector("span").textContent = searchTerm ? "Mencari..." : "Memuat...";

    try {
      // Load the Indonesian recipe dataset once and paginate it in the interface.
      if (!allRecipesCache) {
        statusMessage.textContent = "Memuat semua referensi menu...";
        const response = await fetch(RECIPE_DATA_URL, { signal: requestController.signal });
        if (!response.ok) throw new Error(`Sumber resep merespons HTTP ${response.status}.`);
        const payload = await response.json();
        const sourceRecipes = Array.isArray(payload) ? payload : Array.isArray(payload.recipes) ? payload.recipes : Array.isArray(payload.data) ? payload.data : [];
        allRecipesCache = sourceRecipes.map((recipe, index) => ({
          ...recipe,
          id: recipe.id ?? recipe.ID ?? index + 1,
          title: recipe.title ?? recipe.Title ?? recipe.name ?? recipe.nama ?? recipe.recipe_name ?? recipe.food_name ?? recipe.menu ?? recipe.Nama_Makanan ?? recipe.nama_makanan ?? "Resep Indonesia",
          category: recipe.category ?? recipe.kategori ?? recipe.region ?? recipe.daerah ?? recipe.Asal_Daerah ?? recipe.asal_daerah ?? "Masakan Indonesia",
          thumbnail: recipe.thumbnail ?? recipe.image ?? recipe.foto ?? recipe.image_url ?? recipe.gambar ?? recipe.Image_URL ?? "",
          ingredients: recipe.ingredients ?? recipe.Ingredients ?? recipe.ingredient ?? recipe.bahan ?? recipe.bahan_bahan ?? recipe.komposisi ?? recipe.Bahan ?? [],
          steps: recipe.steps ?? recipe.Steps ?? recipe.instruction ?? recipe.instructions ?? recipe.langkah ?? recipe.cara ?? recipe.cara_memasak ?? recipe.procedure ?? recipe.Cara_Membuat ?? [],
        }));
      }
      const recipes = searchTerm
        ? allRecipesCache.filter((recipe) => `${recipe.title || ""} ${getIngredients(recipe).join(" ")}`.toLocaleLowerCase("id-ID").includes(searchTerm.toLocaleLowerCase("id-ID")))
        : allRecipesCache;
      if (!recipes.length) {
        statusMessage.textContent = searchTerm
          ? `Belum ada hasil untuk "${searchTerm}". Coba kata kunci lain, misalnya ayam, nasi, atau rendang.`
          : "Belum ada referensi menu yang tersedia.";
        return;
      }

      currentRecipes = recipes;
      currentPage = 1;
      renderRecipePage();
      statusMessage.textContent = searchTerm
        ? `${recipes.length} referensi menu ditemukan untuk "${searchTerm}".`
        : `Menampilkan semua ${recipes.length} referensi menu.`;
    } catch (error) {
      if (error.name === "AbortError") return;
      console.error("Referensi menu gagal dimuat:", error);
      statusMessage.textContent =
        "Referensi menu gagal dimuat. Periksa koneksi internet lalu coba lagi.";
    } finally {
      if (activeController !== requestController) return;
      activeController = null;
      searchButton.disabled = false;
      searchButton.querySelector("span").textContent = "Cari menu";
    }
  }

  prevPageButton?.addEventListener("click", () => {
    currentPage -= 1;
    renderRecipePage();
    results.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  nextPageButton?.addEventListener("click", () => {
    currentPage += 1;
    renderRecipePage();
    results.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  pageSizeSelect?.addEventListener("change", () => {
    pageSize = Math.max(1, Number(pageSizeSelect.value) || 12);
    currentPage = 1;
    renderRecipePage();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    searchRecipes(searchInput.value);
  });

  document.querySelectorAll("[data-menu-query]").forEach((button) => {
    button.addEventListener("click", () => {
      searchInput.value = button.dataset.menuQuery || "";
      searchRecipes(searchInput.value);
    });
  });

  document
    .querySelectorAll("[data-close-menu-recipe]")
    .forEach((button) => button.addEventListener("click", closeRecipeModal));
  recipeModal?.addEventListener("click", (event) => {
    if (event.target === recipeModal) closeRecipeModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeRecipeModal();
  });

  searchRecipes("");
}
