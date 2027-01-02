use oxleaf::prelude::*;

/// The blocks of a page, in picker order, under their picker groups.
#[derive(BlockSet)]
#[picker(layout = "Layout", content = "Content", media = "Media")]
pub enum PageBlock {
    #[picker(layout)]
    Hero(Hero),
    #[picker(layout)]
    Columns(Columns),
    #[picker(content)]
    Text(Text),
    #[picker(content)]
    Quote(Quote),
    #[picker(content)]
    Cta(Cta),
    #[picker(media)]
    Image(Image),
    #[picker(media)]
    Gallery(Gallery),
}

/// The blocks of a Columns block: only Column.
#[derive(BlockSet)]
pub enum ColumnSet {
    Column(Column),
}

/// The blocks of a column.
#[derive(BlockSet)]
pub enum ColumnContent {
    Text(Text),
    Image(Image),
}

#[derive(Block)]
#[block(icon = "panel-top")]
#[label_plural("Heroes")]
#[help("A large heading with a subheading and an image.")]
pub struct Hero {
    #[field(required, max = 80)]
    pub heading: String,
    #[field(max = 160)]
    pub subheading: String,
    #[field(accept(image))]
    pub image: Option<AssetId>,
}

#[derive(Block)]
#[block(icon = "columns-2")]
#[label("Columns")]
#[label_plural("Columns")]
#[help("Two to four columns side by side.")]
pub struct Columns {
    #[field(min = 2, max = 4)]
    pub columns: Blocks<ColumnSet>,
}

#[derive(Block)]
#[block(icon = "rectangle-vertical")]
#[label("Column")]
#[help("One column of a Columns block.")]
pub struct Column {
    #[field(max = 3)]
    pub content: Blocks<ColumnContent>,
}

#[derive(Block)]
#[block(icon = "text")]
#[label("Text")]
#[help("Formatted text.")]
pub struct Text {
    #[field(required)]
    pub body: RichText,
}

#[derive(Block)]
#[block(icon = "quote")]
#[label("Quote")]
#[help("A quotation and its author.")]
pub struct Quote {
    #[field(required, max = 280)]
    pub quote: String,
    #[field(max = 80)]
    pub author: String,
}

#[derive(Block)]
#[block(icon = "megaphone")]
#[label("Call to action")]
#[label_plural("Calls to action")]
#[help("A button that links somewhere.")]
pub struct Cta {
    #[field(required, max = 40)]
    pub label: String,
    #[field(required)]
    pub link: Option<Link>,
}

#[derive(Block)]
#[block(icon = "image")]
#[label("Image")]
#[help("One image with a caption.")]
pub struct Image {
    #[field(required, accept(image))]
    pub image: Option<AssetId>,
    #[field(max = 160)]
    pub caption: String,
}

#[derive(Block)]
#[block(icon = "images")]
#[label("Gallery")]
#[label_plural("Galleries")]
#[help("Two to six images.")]
pub struct Gallery {
    #[field(accept(image), min = 2, max = 6)]
    pub images: Vec<AssetId>,
}
